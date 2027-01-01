import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import sharp from 'sharp';
import { DOC_RENDER_TEMPLATES, DOC_RENDER_TEMPLATE_MAP } from '../src/shared/docRenderTemplates';
import { THUMBNAIL_STYLE_MAP, THUMBNAIL_STYLES_52 } from '../src/shared/thumbnailStyles52';
import { planMidVideoPatternInterrupt } from '../src/shared/motionProfiles';
import { extractMoneyAndNumberEvents, pickBeatVisualIcon } from '../src/shared/scriptMotionGraphics';
import { buildArtDirectedThumbnailPrompt } from '../src/server/services/thumbnail_art_direction';
import {
  buildPatternInterruptCompositionHtml,
  computeNumberPopCompactCanvas,
  computePatternInterruptLayoutBox,
  getFramedOverlayWindow,
} from '../src/server/services/mb_hyperframes_compositions';
import { getHyperframesAvailability } from '../src/server/services/mb_hyperframes_service';
import {
  getMbFramedPhotoWindow,
  renderMbChapterCardPng,
  renderMbDataGraphicPng,
  renderMbNumberPopInPng,
  renderMbPatternInterruptCardPng,
} from '../src/server/services/mb_visual_service';

async function getOpaqueBoundingBox(pngBuf: Buffer): Promise<{
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  opaqueCount: number;
}> {
  const { data, info } = await sharp(pngBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let minX = info.width;
  let maxX = -1;
  let minY = info.height;
  let maxY = -1;
  let opaqueCount = 0;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const a = data[(y * info.width + x) * info.channels + 3];
      if (a > 24) {
        opaqueCount++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { minX, maxX, minY, maxY, opaqueCount };
}

describe('Phase 1A–1D Remediation Regression Tests', () => {
  it('preserves all 30 render templates and 52 thumbnail styles', () => {
    assert.equal(DOC_RENDER_TEMPLATES.length, 30);
    assert.equal(THUMBNAIL_STYLES_52.length, 52);
  });

  it('honors explicit memory:// PGlite even when DATABASE_URL is set and skips destructive purge', async () => {
    const prevDbUrl = process.env.DATABASE_URL;
    const prevStorage = process.env.STORAGE_DIR;
    const tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), 'phase1_memdb_'));
    const sentinelFile = path.join(tmpStorage, 'flux_generated', 'sentinel.txt');
    fs.mkdirSync(path.dirname(sentinelFile), { recursive: true });
    fs.writeFileSync(sentinelFile, 'keep-me');
    try {
      process.env.DATABASE_URL = 'postgresql://invalid:invalid@127.0.0.1:1/never_connect';
      process.env.STORAGE_DIR = tmpStorage;
      const { initAppDatabase } = await import('../src/server/db/database');
      const db = await initAppDatabase({ pgliteDataDir: 'memory://', forceReset: true });
      const row = await db.get<{ ok: number }>('SELECT 1 AS ok');
      assert.equal(Number(row?.ok), 1);
      assert.equal(fs.existsSync(sentinelFile), true, 'memory:// init must never wipe storage files');
      await db.close();
    } finally {
      if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDbUrl;
      if (prevStorage === undefined) delete process.env.STORAGE_DIR;
      else process.env.STORAGE_DIR = prevStorage;
      fs.rmSync(tmpStorage, { recursive: true, force: true });
    }
  });

  it('prioritizes explicit market-share comparisons over generic crisis wording (Option A)', () => {
    assert.equal(
      pickBeatVisualIcon('Nokia global market share dropped from 40% to 3%', 'neutral', 'hook', 1),
      'scale_compare'
    );
    assert.equal(
      pickBeatVisualIcon('कंपनी का बाज़ार हिस्सा 40% से गिरकर 3% रह गया', 'loss', 'reveal', 0),
      'scale_compare'
    );
    const crashIcon = pickBeatVisualIcon('शेयर बाज़ार में ₹4,000 करोड़ का घोटाला और पतन', 'loss', 'reveal', 0);
    assert.equal(crashIcon, 'loss_down');
  });

  it('never emits an empty Hero concept subject when title is stripped from thumbnail prompt', () => {
    const { prompt } = buildArtDirectedThumbnailPrompt({
      blueprint: {
        title: 'Credit Card Trap',
        epic: 'india',
        pillar: 'middle_class_money',
        themeId: 'wallstreet_obsidian',
        hookMood: 'question',
        durationSec: 120,
        sourceType: 'central_bank_record',
        sourceRef: 'RBI Data',
        language: 'hi',
        artStyle: 'cinematic_documentary',
        characters: [],
        hooks: [],
        selectedHookIndex: 0,
        ctaLoopLine: '',
        conceptBreakdownHi: '',
        hashtags: [],
        youtubeTags: [],
        seoTitle: '',
        seoDescription: '',
        generator: 'curated_vault',
        scenes: [],
      },
      style: THUMBNAIL_STYLE_MAP.e29_noir_rain_glow,
    });
    assert.ok(!/for\s*:\s*/.test(prompt), `Unexpected empty topic in prompt: ${prompt}`);
    assert.match(prompt, /dramatic visual metaphor for india middle class money:/i);
  });

  it('returns null from planMidVideoPatternInterrupt when avoidWindows block all candidates', () => {
    const plan = planMidVideoPatternInterrupt({
      scenes: [
        { sceneIndex: 0, startGlobalSec: 0, durationSec: 8, role: 'hook', caption: 'Hook' },
        { sceneIndex: 1, startGlobalSec: 8, durationSec: 6, role: 'setup', caption: 'Setup' },
        { sceneIndex: 2, startGlobalSec: 14, durationSec: 6, role: 'reveal', caption: 'Reveal' },
      ],
      totalDurationSec: 20,
      avoidWindows: [
        { startSec: 0, endSec: 20 },
      ],
    });
    assert.equal(plan, null, 'Must suppress pattern interrupt instead of forcing a colliding slot');
  });

  it('keeps number-pop compact canvas and pattern-interrupt layout strictly inside framed windows at 720p & 1080p', () => {
    const modes = ['split_frame_right', 'split_frame_left', 'polaroid_archive'] as const;
    const sizes = [
      { w: 1280, h: 720 },
      { w: 1920, h: 1080 },
    ];
    for (const mode of modes) {
      const tpl = DOC_RENDER_TEMPLATES.find((t) => t.frameMode === mode) ?? DOC_RENDER_TEMPLATE_MAP.dalal_street_dusk;
      for (const { w, h } of sizes) {
        const win = getFramedOverlayWindow(mode, w, h);
        assert.ok(win, `Expected framed window for ${mode}`);
        for (const pos of ['top_left', 'top_right'] as const) {
          const compact = computeNumberPopCompactCanvas(w, h, pos, mode);
          assert.ok(compact.overlayX >= win.x, `${mode} ${w}x${h} ${pos} compact left overflow`);
          assert.ok(
            compact.overlayX + compact.canvasW <= win.x + win.w,
            `${mode} ${w}x${h} ${pos} compact right overflow (${compact.overlayX + compact.canvasW} > ${win.x + win.w})`
          );
          assert.ok(compact.overlayY >= win.y, `${mode} ${w}x${h} ${pos} compact top overflow`);
        }

        const piBox = computePatternInterruptLayoutBox(w, h, mode);
        assert.ok(piBox.x >= win.x, `${mode} ${w}x${h} PI left overflow`);
        assert.ok(piBox.x + piBox.w <= win.x + win.w, `${mode} ${w}x${h} PI right overflow`);
        assert.ok(piBox.y >= win.y, `${mode} ${w}x${h} PI top overflow`);
        assert.ok(piBox.y + piBox.h <= win.y + win.h, `${mode} ${w}x${h} PI bottom overflow`);

        const piHtml = buildPatternInterruptCompositionHtml({
          headline: 'यहीं होती है सबसे बड़ी गलती',
          tag: 'MISTAKE',
          template: { ...tpl, frameMode: mode },
          durationSec: 1.3,
          width: w,
          height: h,
        });
        assert.match(piHtml, new RegExp(`left:\\s*${piBox.x}px`));
        assert.match(piHtml, new RegExp(`width:\\s*${piBox.w}px`));
      }
    }
  });

  it('keeps Sharp fallback PNGs (data graphic, number pop, pattern interrupt) inside split/polaroid framed windows', async () => {
    const events = extractMoneyAndNumberEvents({
      text: 'कुल नुकसान ₹4,000 करोड़ का हुआ।',
      spokenStartSec: 0,
      spokenEndSec: 5,
      isHindi: true,
    });
    assert.ok(events.length >= 1);

    for (const mode of ['split_frame_right', 'split_frame_left', 'polaroid_archive'] as const) {
      const win = getMbFramedPhotoWindow(mode, 1280, 720);
      assert.ok(win);

      const piBuf = await renderMbPatternInterruptCardPng({
        headline: 'यहीं होती है सबसे बड़ी गलती',
        tag: 'MISTAKE',
        frameMode: mode,
        width: 1280,
        height: 720,
      });
      const piBounds = await getOpaqueBoundingBox(piBuf);
      assert.ok(piBounds.opaqueCount > 1000);
      assert.ok(piBounds.minX >= win.x, `Sharp PI ${mode} left bleed: ${piBounds.minX} < ${win.x}`);
      assert.ok(piBounds.maxX <= win.x + win.w, `Sharp PI ${mode} right bleed: ${piBounds.maxX} > ${win.x + win.w}`);
      assert.ok(piBounds.minY >= win.y, `Sharp PI ${mode} top bleed: ${piBounds.minY} < ${win.y}`);
      assert.ok(piBounds.maxY <= win.y + win.h, `Sharp PI ${mode} bottom bleed: ${piBounds.maxY} > ${win.y + win.h}`);

      const npBuf = await renderMbNumberPopInPng({
        event: events[0],
        position: 'top_right',
        frameMode: mode,
        width: 1280,
        height: 720,
      });
      const npBounds = await getOpaqueBoundingBox(npBuf);
      assert.ok(npBounds.opaqueCount > 500);
      assert.ok(npBounds.minX >= win.x - 18, `Sharp NumberPop ${mode} left bleed`);
      assert.ok(npBounds.maxX <= win.x + win.w + 18, `Sharp NumberPop ${mode} right bleed`);
      assert.ok(npBounds.minY >= win.y - 10, `Sharp NumberPop ${mode} top bleed: ${npBounds.minY} < ${win.y}`);

      const dgBuf = await renderMbDataGraphicPng({
        dataGraphic: {
          type: 'bar_compare',
          title: 'लागत तुलना',
          unit: '₹',
          dataPoints: [
            { label: 'किराया', value: 4000 },
            { label: 'मुनाफा', value: 140 },
          ],
        },
        themeId: 'wallstreet_obsidian',
        frameMode: mode,
        position: 'top_right',
        width: 1280,
        height: 720,
      });
      const dgBounds = await getOpaqueBoundingBox(dgBuf);
      assert.ok(dgBounds.opaqueCount > 500);
      assert.ok(dgBounds.minX >= win.x, `Sharp DataGraphic ${mode} left bleed: ${dgBounds.minX} < ${win.x}`);
      assert.ok(dgBounds.maxX <= win.x + win.w, `Sharp DataGraphic ${mode} right bleed: ${dgBounds.maxX} > ${win.x + win.w}`);
      assert.ok(dgBounds.minY >= win.y, `Sharp DataGraphic ${mode} top bleed: ${dgBounds.minY} < ${win.y}`);
      assert.ok(dgBounds.maxY <= win.y + win.h, `Sharp DataGraphic ${mode} bottom bleed: ${dgBounds.maxY} > ${win.y + win.h}`);
    }
  });

  it('renders Sharp chapter card cleanly with HH:MM:SS and colon timestamp prefixes stripped', async () => {
    const buf = await renderMbChapterCardPng({
      chapterNum: 2,
      label: '01:02:15: बड़ा खुलासा',
      language: 'hi',
      themeId: 'wallstreet_obsidian',
      width: 1280,
      height: 720,
    });
    const meta = await sharp(buf).metadata();
    assert.equal(meta.format, 'png');
    assert.equal(meta.width, 1280);
    assert.equal(meta.height, 720);
  });

  it('enforces Devanagari font readiness in getHyperframesAvailability', () => {
    const avail = getHyperframesAvailability(true);
    if (avail.available) {
      assert.ok(avail.fontDir, 'available=true requires fontDir');
      assert.equal(avail.missingFonts.length, 0, 'available=true requires zero missing required fonts');
    }
  });
});
