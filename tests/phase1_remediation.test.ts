import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
import { buildAnimatedChartOverlayFilterChain } from '../src/server/engines/mb_render_plan';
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

/**
 * Separates actual visible card geometry (opaque fill/border/text or non-black RGB)
 * from SVG <feDropShadow> pure-black translucent halo pixels.
 */
async function analyzeVisibleCardVsShadow(
  pngBuf: Buffer,
  win: { x: number; y: number; w: number; h: number }
): Promise<{
  visibleBounds: { minX: number; maxX: number; minY: number; maxY: number; count: number };
  outsideNonShadowCount: number;
  outsideShadowCount: number;
  outsideShadowMaxRgb: number;
  outsideShadowMaxAlpha: number;
}> {
  const { data, info } = await sharp(pngBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let minX = info.width;
  let maxX = -1;
  let minY = info.height;
  let maxY = -1;
  let count = 0;
  let outsideNonShadowCount = 0;
  let outsideShadowCount = 0;
  let outsideShadowMaxRgb = 0;
  let outsideShadowMaxAlpha = 0;

  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const idx = (y * info.width + x) * info.channels;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      const maxRgb = Math.max(r, g, b);
      // Card body has fill-opacity ~0.95 (a >= 220) and non-black brand surface/border/text.
      const isVisibleContent = a > 210 || (a > 40 && maxRgb > 12);
      if (isVisibleContent) {
        count++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const outside = x < win.x || x >= win.x + win.w || y < win.y || y >= win.y + win.h;
      if (outside && a > 24) {
        if (isVisibleContent) {
          outsideNonShadowCount++;
        } else {
          outsideShadowCount++;
          if (maxRgb > outsideShadowMaxRgb) outsideShadowMaxRgb = maxRgb;
          if (a > outsideShadowMaxAlpha) outsideShadowMaxAlpha = a;
        }
      }
    }
  }
  return {
    visibleBounds: { minX, maxX, minY, maxY, count },
    outsideNonShadowCount,
    outsideShadowCount,
    outsideShadowMaxRgb,
    outsideShadowMaxAlpha,
  };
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

      for (const pos of ['top_right', 'top_left'] as const) {
        const npBuf = await renderMbNumberPopInPng({
          event: events[0],
          position: pos,
          frameMode: mode,
          width: 1280,
          height: 720,
        });
        const npAnalysis = await analyzeVisibleCardVsShadow(npBuf, win);
        assert.ok(npAnalysis.visibleBounds.count > 500, `Expected visible card pixels for ${mode} ${pos}`);
        assert.ok(
          npAnalysis.visibleBounds.minX >= win.x,
          `Sharp NumberPop ${mode} ${pos} visible content left bleed: ${npAnalysis.visibleBounds.minX} < ${win.x}`
        );
        assert.ok(
          npAnalysis.visibleBounds.maxX < win.x + win.w,
          `Sharp NumberPop ${mode} ${pos} visible content right bleed: ${npAnalysis.visibleBounds.maxX} >= ${win.x + win.w}`
        );
        assert.ok(
          npAnalysis.visibleBounds.minY >= win.y,
          `Sharp NumberPop ${mode} ${pos} visible content top bleed: ${npAnalysis.visibleBounds.minY} < ${win.y}`
        );
        assert.ok(
          npAnalysis.visibleBounds.maxY < win.y + win.h,
          `Sharp NumberPop ${mode} ${pos} visible content bottom bleed: ${npAnalysis.visibleBounds.maxY} >= ${win.y + win.h}`
        );
        assert.equal(
          npAnalysis.outsideNonShadowCount,
          0,
          `Sharp NumberPop ${mode} ${pos} leaked ${npAnalysis.outsideNonShadowCount} non-shadow pixel(s) outside window`
        );
        if (npAnalysis.outsideShadowCount > 0) {
          assert.ok(
            npAnalysis.outsideShadowMaxRgb <= 6 && npAnalysis.outsideShadowMaxAlpha <= 140,
            `Unexpected non-shadow halo outside ${mode} ${pos}: maxRgb=${npAnalysis.outsideShadowMaxRgb}, maxAlpha=${npAnalysis.outsideShadowMaxAlpha}`
          );
        }
      }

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

  it('keeps FFmpeg animated Sharp data-graphic entry slides and stamp_reveal strictly inside framed windows', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase1_dg_anim_'));
    try {
      const width = 1280;
      const height = 720;
      const fps = 30;
      const modes = ['split_frame_left', 'split_frame_right', 'polaroid_archive'] as const;
      const dgSpec = {
        type: 'bar_compare' as const,
        title: 'लागत तुलना',
        unit: '₹',
        dataPoints: [
          { label: 'किराया', value: 4000 },
          { label: 'मुनाफा', value: 140 },
        ],
      };

      const checkCases: Array<{
        width: number;
        height: number;
        mode: (typeof modes)[number];
        position: 'top_left' | 'top_right' | 'bottom_right';
        style: 'bar_grow_right' | 'wipe_up' | 'spotlight_sweep' | 'stamp_reveal';
      }> = [
        { width: 1280, height: 720, mode: 'split_frame_left', position: 'top_left', style: 'bar_grow_right' },
        { width: 1920, height: 1080, mode: 'split_frame_left', position: 'top_left', style: 'bar_grow_right' },
        { width: 1280, height: 720, mode: 'split_frame_left', position: 'top_right', style: 'stamp_reveal' },
        { width: 1280, height: 720, mode: 'split_frame_right', position: 'top_right', style: 'bar_grow_right' },
        { width: 1280, height: 720, mode: 'split_frame_right', position: 'top_left', style: 'stamp_reveal' },
        { width: 1280, height: 720, mode: 'polaroid_archive', position: 'top_right', style: 'bar_grow_right' },
        { width: 1280, height: 720, mode: 'polaroid_archive', position: 'bottom_right', style: 'wipe_up' },
        { width: 1280, height: 720, mode: 'polaroid_archive', position: 'top_left', style: 'spotlight_sweep' },
        { width: 1280, height: 720, mode: 'polaroid_archive', position: 'top_right', style: 'stamp_reveal' },
      ];

      for (const tc of checkCases) {
        const win = getFramedOverlayWindow(tc.mode, tc.width, tc.height);
        assert.ok(win, `Expected framed window for ${tc.mode}`);
        const pngBuf = await renderMbDataGraphicPng({
          dataGraphic: dgSpec,
          themeId: 'wallstreet_obsidian',
          frameMode: tc.mode,
          position: tc.position,
          width: tc.width,
          height: tc.height,
        });
        const pngPath = path.join(tmpDir, `${tc.width}_${tc.mode}_${tc.position}_${tc.style}.png`);
        fs.writeFileSync(pngPath, pngBuf);

        const chain = [
          '[0:v]format=rgba[base]',
          ...buildAnimatedChartOverlayFilterChain({
            inputIdx: 1,
            baseLabel: '[base]',
            outLabel: '[out]',
            tag: 'dgtest',
            style: tc.style,
            startSec: 0,
            endSec: 1.0,
            width: tc.width,
            height: tc.height,
            fps,
            position: tc.position,
            frameMode: tc.mode,
          }),
        ].join(';');

        // Output raw RGBA frames over a transparent canvas for 0..0.40s at 30fps (captures frame-1..8 entry slide + post-settle frames).
        const raw = execFileSync(
          'ffmpeg',
          [
            '-v',
            'error',
            '-f',
            'lavfi',
            '-i',
            `color=c=black@0.0:s=${tc.width}x${tc.height}:r=${fps}:d=0.4,format=rgba`,
            '-i',
            pngPath,
            '-filter_complex',
            chain,
            '-map',
            '[out]',
            '-t',
            '0.4',
            '-f',
            'rawvideo',
            '-pix_fmt',
            'rgba',
            'pipe:1',
          ],
          { maxBuffer: 128 * 1024 * 1024 }
        );

        const frameBytes = tc.width * tc.height * 4;
        const frameCount = Math.floor(raw.length / frameBytes);
        assert.ok(frameCount >= 10, `Expected >=10 decoded frames for ${tc.mode}/${tc.style}, got ${frameCount}`);

        let restingVisibleCount = 0;
        for (let fi = 0; fi < frameCount; fi++) {
          const offset = fi * frameBytes;
          let outsideCount = 0;
          let insideCount = 0;
          for (let y = 0; y < tc.height; y++) {
            const rowOff = offset + y * tc.width * 4;
            const yOut = y < win.y || y >= win.y + win.h;
            for (let x = 0; x < tc.width; x++) {
              const a = raw[rowOff + x * 4 + 3];
              if (a > 12) {
                if (yOut || x < win.x || x >= win.x + win.w) {
                  outsideCount++;
                } else {
                  insideCount++;
                }
              }
            }
          }
          assert.equal(
            outsideCount,
            0,
            `FFmpeg ${tc.width}x${tc.height} ${tc.mode}/${tc.position}/${tc.style} frame ${fi} leaked ${outsideCount} pixel(s) outside window (${win.x},${win.y},${win.w},${win.h})`
          );
          if (fi === frameCount - 1) restingVisibleCount = insideCount;
        }
        assert.ok(
          restingVisibleCount > 500,
          `Expected visible card pixels on resting frame for ${tc.mode}/${tc.style}, got ${restingVisibleCount}`
        );
      }

      // Full-bleed and letterbox_239 keep standard uncropped full-frame overlay chain.
      for (const mode of ['full_bleed', 'letterbox_239'] as const) {
        const filters = buildAnimatedChartOverlayFilterChain({
          inputIdx: 1,
          baseLabel: '[0:v]',
          outLabel: '[out]',
          tag: 'dgunf',
          style: 'bar_grow_right',
          startSec: 0.5,
          endSec: 3.0,
          width,
          height,
          fps: 30,
          position: 'top_right',
          frameMode: mode,
        }).join(';');
        assert.doesNotMatch(filters, /crop=/, `${mode} should not apply framed-window crop`);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('renders Sharp chapter card cleanly with HH:MM:SS and colon timestamp prefixes stripped from rendered output', async () => {
    const cleanHi = await renderMbChapterCardPng({
      chapterNum: 2,
      label: 'बड़ा खुलासा',
      language: 'hi',
      themeId: 'wallstreet_obsidian',
      width: 1280,
      height: 720,
    });
    const meta = await sharp(cleanHi).metadata();
    assert.equal(meta.format, 'png');
    assert.equal(meta.width, 1280);
    assert.equal(meta.height, 720);

    for (const prefixed of [
      '01:02:15: बड़ा खुलासा',
      '01:02:15 - बड़ा खुलासा',
      '00:42 • बड़ा खुलासा',
      'CHAPTER 2: बड़ा खुलासा',
    ]) {
      const rendered = await renderMbChapterCardPng({
        chapterNum: 2,
        label: prefixed,
        language: 'hi',
        themeId: 'wallstreet_obsidian',
        width: 1280,
        height: 720,
      });
      assert.equal(
        Buffer.compare(rendered, cleanHi),
        0,
        `Rendered chapter card for "${prefixed}" must match stripped "बड़ा खुलासा" byte-for-byte`
      );
    }

    // Non-vacuous control: an unstripped numeric prefix must visibly change the rendered PNG.
    const controlHi = await renderMbChapterCardPng({
      chapterNum: 2,
      label: '999 बड़ा खुलासा',
      language: 'hi',
      themeId: 'wallstreet_obsidian',
      width: 1280,
      height: 720,
    });
    assert.notEqual(
      Buffer.compare(controlHi, cleanHi),
      0,
      'Control chapter card with unstripped prefix must differ from clean reference'
    );

    const cleanEn = await renderMbChapterCardPng({
      chapterNum: 2,
      label: 'Big Reveal',
      language: 'hinglish',
      themeId: 'wallstreet_obsidian',
      width: 1280,
      height: 720,
    });
    const prefixedEn = await renderMbChapterCardPng({
      chapterNum: 2,
      label: '01:02:15: Big Reveal',
      language: 'hinglish',
      themeId: 'wallstreet_obsidian',
      width: 1280,
      height: 720,
    });
    assert.equal(
      Buffer.compare(prefixedEn, cleanEn),
      0,
      'Rendered Hinglish chapter card must strip HH:MM:SS prefix byte-for-byte'
    );
  });

  it('enforces Devanagari font readiness in getHyperframesAvailability', () => {
    const avail = getHyperframesAvailability(true);
    if (avail.available) {
      assert.ok(avail.fontDir, 'available=true requires fontDir');
      assert.equal(avail.missingFonts.length, 0, 'available=true requires zero missing required fonts');
    }
  });
});
