import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';

import {
  buildHyperframesCacheKey,
  createEmptyHyperframesStats,
  getHyperframesAvailability,
  getHyperframesCacheStats,
  getHyperframesRuntimeSummary,
  isHyperframesCacheEnabled,
  normalizeFallbackReason,
  pruneHyperframesCache,
  recordHyperframesStat,
  renderHyperframesClip,
  shouldRetryHyperframesError,
} from '../src/server/services/mb_hyperframes_service';
import {
  buildBreakdownBackdropCompositionHtml,
  buildCaptionTrackCompositionHtml,
  buildNumberPopInCompositionHtml,
  buildOutroEndCardCompositionHtml,
  getFramedOverlayWindow,
} from '../src/server/services/mb_hyperframes_compositions';
import type { MBOutroVariantId } from '../src/server/services/mb_visual_service';
import { DOC_RENDER_TEMPLATES } from '../src/shared/docRenderTemplates';
import { THUMBNAIL_STYLES_52 } from '../src/shared/thumbnailStyles52';

function extractFrameRgba(
  videoPath: string,
  timeSec: number,
  outPng: string,
  isWebmAlpha = false
): void {
  const args = [
    '-y',
    '-v',
    'error',
    ...(isWebmAlpha ? ['-c:v', 'libvpx-vp9'] : []),
    '-ss',
    timeSec.toFixed(3),
    '-i',
    videoPath,
    '-frames:v',
    '1',
    '-f',
    'image2',
    outPng,
  ];
  execFileSync('ffmpeg', args, { stdio: 'pipe' });
}

function meanAbsPixelDiff(bufA: Buffer, bufB: Buffer): number {
  const len = Math.min(bufA.length, bufB.length);
  if (len === 0) return 0;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += Math.abs(bufA[i] - bufB[i]);
  }
  return sum / len;
}

describe('Phase 3 & 4 HyperFrames hardening and live E2E verification', () => {
  let tmpRoot = '';
  let tmpCacheDir = '';

  before(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hf_phase34_'));
    tmpCacheDir = path.join(tmpRoot, 'cache');
    fs.mkdirSync(tmpCacheDir, { recursive: true });
  });

  after(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  describe('Phase 3: Caching, retries, fallback normalization & diagnostics', () => {
    it('builds deterministic SHA-256 cache keys sensitive to format, fps, quality, and HTML', () => {
      const k1 = buildHyperframesCacheKey({ html: '<div>A</div>', format: 'mp4', fps: 20, quality: 'draft' });
      const k2 = buildHyperframesCacheKey({ html: '<div>A</div>', format: 'mp4', fps: 20, quality: 'draft' });
      const kFmt = buildHyperframesCacheKey({ html: '<div>A</div>', format: 'webm', fps: 20, quality: 'draft' });
      const kFps = buildHyperframesCacheKey({ html: '<div>A</div>', format: 'mp4', fps: 24, quality: 'draft' });
      const kQual = buildHyperframesCacheKey({ html: '<div>A</div>', format: 'mp4', fps: 20, quality: 'standard' });
      const kHtml = buildHyperframesCacheKey({ html: '<div>B</div>', format: 'mp4', fps: 20, quality: 'draft' });

      assert.equal(k1, k2);
      assert.equal(k1.length, 32);
      assert.notEqual(k1, kFmt);
      assert.notEqual(k1, kFps);
      assert.notEqual(k1, kQual);
      assert.notEqual(k1, kHtml);
    });

    it('normalizes fallback reasons and retries only transient Chromium disconnects', () => {
      assert.equal(normalizeFallbackReason('hyperframes_timeout_32000ms'), 'timeout');
      assert.equal(normalizeFallbackReason('Protocol error (Page.captureScreenshot): Target closed'), 'browser_disconnected');
      assert.equal(normalizeFallbackReason('below_min_size'), 'empty_output_file');
      assert.equal(normalizeFallbackReason('budget_exhausted'), 'budget_exhausted');
      assert.equal(normalizeFallbackReason('aborted'), 'aborted');

      assert.equal(shouldRetryHyperframesError('Target closed'), true);
      assert.equal(shouldRetryHyperframesError('Browser has disconnected'), true);
      assert.equal(shouldRetryHyperframesError('hyperframes_timeout_32000ms'), false);
      assert.equal(shouldRetryHyperframesError('aborted'), false);
      assert.equal(shouldRetryHyperframesError('chromium_not_found'), false);
      assert.equal(shouldRetryHyperframesError('budget_exhausted'), false);
    });

    it('tracks cacheHits, retriedClips, and fallbackReasons without changing byKind shape', () => {
      const stats = createEmptyHyperframesStats();
      recordHyperframesStat(stats, 'outro_end_card', {
        ok: true,
        durationMs: 12,
        cached: true,
        attempts: 0,
      });
      recordHyperframesStat(stats, 'breakdown_backdrop', {
        ok: true,
        durationMs: 4200,
        cached: false,
        attempts: 2,
      });
      recordHyperframesStat(stats, 'data_graphic', {
        ok: false,
        durationMs: 15000,
        fallbackReason: 'hyperframes_timeout_15000ms',
        attempts: 1,
      });

      assert.equal(stats.renderedClips, 2);
      assert.equal(stats.fallbackClips, 1);
      assert.equal(stats.cacheHits, 1);
      assert.equal(stats.retriedClips, 1);
      assert.deepEqual(stats.fallbackReasons, { timeout: 1 });
      assert.deepEqual(stats.byKind.outro_end_card, { ok: 1, fallback: 0, ms: 12 });
    });

    it('prunes cache by maxEntries and maxBytes using LRU mtime and cleans stale .tmp files', () => {
      const pruneDir = path.join(tmpRoot, 'prune_test');
      fs.mkdirSync(pruneDir, { recursive: true });

      const mkFile = (name: string, bytes: number, ageSec: number) => {
        const p = path.join(pruneDir, name);
        fs.writeFileSync(p, Buffer.alloc(bytes, 1));
        const t = new Date(Date.now() - ageSec * 1000);
        fs.utimesSync(p, t, t);
        return p;
      };

      const oldest = mkFile('a.mp4', 1000, 300);
      const middle = mkFile('b.mp4', 1000, 120);
      const newest = mkFile('c.mp4', 1000, 10);
      const staleTmp = mkFile('d.mp4.123.tmp', 500, 600);
      const freshTmp = mkFile('e.mp4.123.tmp', 500, 5);

      const res = pruneHyperframesCache(pruneDir, { maxEntries: 2, maxBytes: 10_000 });
      assert.equal(res.remainingEntries, 2);
      assert.equal(fs.existsSync(oldest), false);
      assert.equal(fs.existsSync(middle), true);
      assert.equal(fs.existsSync(newest), true);
      assert.equal(fs.existsSync(staleTmp), false);
      assert.equal(fs.existsSync(freshTmp), true);

      const cacheStats = getHyperframesCacheStats(pruneDir);
      assert.equal(cacheStats.entries, 2);
      assert.equal(cacheStats.totalBytes, 2000);
    });

    it('exposes additive runtime summary fields and wires Phase 3 options in renderer and routes', () => {
      assert.equal(isHyperframesCacheEnabled(false), false);
      assert.equal(isHyperframesCacheEnabled(true), true);

      const summary = getHyperframesRuntimeSummary(false, tmpCacheDir);
      assert.equal(typeof summary.available, 'boolean');
      assert.ok(summary.cache && typeof summary.cache.enabled === 'boolean');
      assert.ok(typeof summary.versionTag === 'string' && summary.versionTag.length > 0);

      const routesSrc = fs.readFileSync(path.resolve('src/server/api/mb_routes.ts'), 'utf8');
      assert.ok(routesSrc.includes('getHyperframesRuntimeSummary()'));

      const rendererSrc = fs.readFileSync(path.resolve('src/server/engines/mb_video_renderer.ts'), 'utf8');
      assert.ok(rendererSrc.includes('minOutputBytes: 5_001'));
      assert.ok(rendererSrc.includes('retries: 1'));
    });
  });

  describe('Phase 4: Real headless Chromium E2E renders & visual parity', () => {
    it('renders Breakdown Backdrop MP4, verifies ffprobe output, and serves second call from cache', async (t) => {
      const avail = getHyperframesAvailability(true);
      if (!avail.available) {
        t.skip(`HyperFrames Chromium unavailable: ${avail.reason}`);
        return;
      }

      const tpl = DOC_RENDER_TEMPLATES[0];
      const html = buildBreakdownBackdropCompositionHtml({
        label: 'Q4 Revenue ₹4,500 Cr',
        subLabel: 'EBITDA +18.3%',
        assetType: 'ledger_canvas',
        template: tpl,
        durationSec: 1.0,
        width: 640,
        height: 360,
        holdAtEnd: true,
      });

      const out1 = path.join(tmpRoot, 'bd_e2e_1.mp4');
      const out2 = path.join(tmpRoot, 'bd_e2e_2.mp4');

      const r1 = await renderHyperframesClip({
        html,
        outputPath: out1,
        format: 'mp4',
        fps: 12,
        quality: 'draft',
        maxRenderMs: 45_000,
        cache: true,
        cacheDir: tmpCacheDir,
        minOutputBytes: 5_001,
      });
      assert.equal(r1.ok, true, `Breakdown backdrop render failed: ${r1.fallbackReason}`);
      assert.equal(r1.cached, false);
      assert.equal(r1.attempts, 1);
      assert.ok(fs.statSync(out1).size > 5_000);

      const probeRaw = execFileSync(
        'ffprobe',
        ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height', '-of', 'json', out1],
        { encoding: 'utf8' }
      );
      const stream = JSON.parse(probeRaw).streams[0];
      assert.equal(stream.width, 640);
      assert.equal(stream.height, 360);
      assert.equal(stream.codec_name, 'h264');

      const r2 = await renderHyperframesClip({
        html,
        outputPath: out2,
        format: 'mp4',
        fps: 12,
        quality: 'draft',
        maxRenderMs: 45_000,
        cache: true,
        cacheDir: tmpCacheDir,
        minOutputBytes: 5_001,
      });
      assert.equal(r2.ok, true);
      assert.equal(r2.cached, true, 'second identical render should hit cache');
      assert.equal(r2.attempts, 0);
      assert.equal(fs.statSync(out2).size, fs.statSync(out1).size);
    });

    it('renders NumberPop count-up WebM with real pixel progression from start to mid to final frame', async (t) => {
      const avail = getHyperframesAvailability();
      if (!avail.available) {
        t.skip(`HyperFrames Chromium unavailable: ${avail.reason}`);
        return;
      }

      const tpl = DOC_RENDER_TEMPLATES[0];
      const html = buildNumberPopInCompositionHtml({
        event: {
          id: 'np_e2e_1',
          rawText: '₹1,25,000 Cr',
          displayValue: '₹1,25,000 Cr',
          contextLabel: 'Market Cap',
          sentiment: 'profit',
          sentimentTag: 'GROWTH',
          triggerSec: 0,
          durationSec: 2.0,
          charIndex: 0,
          sfxKind: 'profit_chime',
        },
        position: 'top_right',
        template: tpl,
        durationSec: 1.0,
        width: 960,
        height: 540,
        holdAtEnd: true,
      });

      const outWebm = path.join(tmpRoot, 'numpop_e2e.webm');
      const res = await renderHyperframesClip({
        html,
        outputPath: outWebm,
        format: 'webm',
        fps: 12,
        quality: 'draft',
        maxRenderMs: 45_000,
        cache: false,
      });
      assert.equal(res.ok, true, `NumberPop render failed: ${res.fallbackReason}`);

      const fStart = path.join(tmpRoot, 'np_start.png');
      const fMid = path.join(tmpRoot, 'np_mid.png');
      const fEnd = path.join(tmpRoot, 'np_end.png');
      extractFrameRgba(outWebm, 0.25, fStart, true);
      extractFrameRgba(outWebm, 0.45, fMid, true);
      extractFrameRgba(outWebm, 0.83, fEnd, true);

      const startRaw = await sharp(fStart).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const midRaw = await sharp(fMid).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const endRaw = await sharp(fEnd).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      assert.equal(endRaw.info.width, 960);
      assert.equal(endRaw.info.height, 540);

      let opaqueEnd = 0;
      for (let i = 3; i < endRaw.data.length; i += 4) {
        if (endRaw.data[i] > 200) opaqueEnd++;
      }
      assert.ok(opaqueEnd > 500, 'NumberPop final frame should contain visible card pixels');

      const diffStartEnd = meanAbsPixelDiff(startRaw.data, endRaw.data);
      const diffMidEnd = meanAbsPixelDiff(midRaw.data, endRaw.data);
      assert.ok(
        diffStartEnd > 0.1 || diffMidEnd > 0.1,
        `Expected animated pixel delta across count-up frames (start→end=${diffStartEnd.toFixed(4)}, mid→end=${diffMidEnd.toFixed(4)})`
      );
    });

    it('renders all 5 Outro variants via Chromium and confirms visually distinct pixel output', async (t) => {
      const avail = getHyperframesAvailability();
      if (!avail.available) {
        t.skip(`HyperFrames Chromium unavailable: ${avail.reason}`);
        return;
      }

      const tpl = DOC_RENDER_TEMPLATES[0];
      const variants: MBOutroVariantId[] = [
        'classic_vault',
        'split_accent_band',
        'editorial_framed_card',
        'minimal_cinematic',
        'spotlight_emblem',
      ];
      const hashes = new Map<MBOutroVariantId, string>();
      const rawFrames = new Map<MBOutroVariantId, Buffer>();

      for (const variant of variants) {
        const html = buildOutroEndCardCompositionHtml({
          ctaLine: 'Subscribe for the next deep dive',
          disclaimer: 'Educational purposes only.',
          brandWordmark: 'Finance ki files',
          brandHandle: '@financekifiles',
          variant,
          template: tpl,
          durationSec: 1.5,
          width: 640,
          height: 360,
          holdAtEnd: true,
        });
        const outMp4 = path.join(tmpRoot, `outro_${variant}.mp4`);
        const res = await renderHyperframesClip({
          html,
          outputPath: outMp4,
          format: 'mp4',
          fps: 12,
          quality: 'draft',
          maxRenderMs: 45_000,
          cache: true,
          cacheDir: tmpCacheDir,
          minOutputBytes: 5_001,
        });
        assert.equal(res.ok, true, `Outro variant ${variant} failed: ${res.fallbackReason}`);

        const framePng = path.join(tmpRoot, `outro_${variant}.png`);
        extractFrameRgba(outMp4, 1.35, framePng, false);
        const raw = await sharp(framePng).ensureAlpha().raw().toBuffer();
        rawFrames.set(variant, raw);
        hashes.set(variant, crypto.createHash('sha256').update(raw).digest('hex'));
      }

      for (let i = 0; i < variants.length; i++) {
        for (let j = i + 1; j < variants.length; j++) {
          const a = variants[i];
          const b = variants[j];
          assert.notEqual(hashes.get(a), hashes.get(b), `Rendered outro frames for ${a} and ${b} must differ`);
          const diff = meanAbsPixelDiff(rawFrames.get(a)!, rawFrames.get(b)!);
          assert.ok(diff > 1.0, `Expected distinct visual output between ${a} and ${b}, meanDiff=${diff.toFixed(2)}`);
        }
      }
    });

    it('renders split_frame_left Caption Track WebM strictly inside the framed photo window with zero sidebar overlap', async (t) => {
      const avail = getHyperframesAvailability();
      if (!avail.available) {
        t.skip(`HyperFrames Chromium unavailable: ${avail.reason}`);
        return;
      }

      const splitLeftTpl = DOC_RENDER_TEMPLATES.find((tpl) => tpl.frameMode === 'split_frame_left');
      assert.ok(splitLeftTpl);
      const w = 960;
      const h = 540;
      const win = getFramedOverlayWindow('split_frame_left', w, h);
      assert.ok(win);

      const html = buildCaptionTrackCompositionHtml({
        beats: [
          {
            startSec: 0.05,
            endSec: 0.95,
            text: 'India grew ₹4,500 Cr fast',
            words: [
              { text: 'India', startSec: 0.05, endSec: 0.25 },
              { text: 'grew', startSec: 0.25, endSec: 0.45 },
              { text: '₹4,500', startSec: 0.45, endSec: 0.65, isHighlighted: true },
              { text: 'Cr', startSec: 0.65, endSec: 0.80 },
              { text: 'fast', startSec: 0.80, endSec: 0.95 },
            ],
          },
        ],
        template: splitLeftTpl,
        highlightWords: ['India'],
        durationSec: 1.0,
        width: w,
        height: h,
      });

      const outWebm = path.join(tmpRoot, 'cap_split_left.webm');
      const res = await renderHyperframesClip({
        html,
        outputPath: outWebm,
        format: 'webm',
        fps: 12,
        quality: 'draft',
        maxRenderMs: 45_000,
        cache: false,
      });
      assert.equal(res.ok, true, `Caption track render failed: ${res.fallbackReason}`);

      const framePng = path.join(tmpRoot, 'cap_split_left.png');
      extractFrameRgba(outWebm, 0.50, framePng, true);
      const { data, info } = await sharp(framePng).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

      let opaqueInPhotoBand = 0;
      let opaqueInRightSidebar = 0;
      const rightEdge = win.x + win.w + 4; // 4px anti-aliasing tolerance
      for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
          const alpha = data[(y * info.width + x) * info.channels + 3];
          if (alpha > 40) {
            if (x >= win.x && x <= win.x + win.w) opaqueInPhotoBand++;
            if (x > rightEdge) opaqueInRightSidebar++;
          }
        }
      }

      assert.ok(opaqueInPhotoBand > 150, `Expected visible caption pixels inside photo window, got ${opaqueInPhotoBand}`);
      assert.equal(opaqueInRightSidebar, 0, `Expected zero caption pixels leaking into right sidebar (x > ${rightEdge}), got ${opaqueInRightSidebar}`);
    });
  });

  describe('Preset preservation check', () => {
    it('keeps all 30 video templates and 52 thumbnail styles intact', () => {
      assert.equal(DOC_RENDER_TEMPLATES.length, 30);
      assert.equal(THUMBNAIL_STYLES_52.length, 52);
    });
  });
});
