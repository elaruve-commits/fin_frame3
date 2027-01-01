import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  planBalancedPerSceneBudgets,
  resolveHyperframesCadence,
  resolveHyperframesVp9Config,
} from '../src/server/services/mb_hyperframes_service';
import {
  buildBoldTextBeatCompositionHtml,
  buildChapterCardCompositionHtml,
  buildDataGraphicCompositionHtml,
  buildLowerThirdCompositionHtml,
  buildNumberPopInCompositionHtml,
} from '../src/server/services/mb_hyperframes_compositions';
import { buildSmoothSubpixelKenBurnsFilter } from '../src/server/engines/mb_render_plan';
import {
  computeImageDHash,
  ensureMinimumPlateResolution,
  hammingDistanceHex,
  inspectSceneImageQuality,
} from '../src/server/services/mb_image_quality';
import {
  parseFrameRateFraction,
  parseFreezeDetectStderr,
  parseMpDecimateDuplicateStats,
  runPostRenderMp4QaGate,
} from '../src/server/engines/mb_auto_qa_gate';

const execFileAsync = promisify(execFile);

async function runTests(): Promise<void> {
  // 1. Cadence planner: native 30fps or intentional exact 15fps, NEVER 20fps
  {
    const cinemaOk = resolveHyperframesCadence({ renderMode: 'cinema', availableMemoryMb: 1650 });
    assert.equal(cinemaOk.overlayFps, 30);
    assert.equal(cinemaOk.outroFps, 30);
    assert.equal(cinemaOk.dupFactor, 1);
    assert.equal(cinemaOk.strategy, 'native_30');

    const fastPlan = resolveHyperframesCadence({ renderMode: 'fast', availableMemoryMb: 2048 });
    assert.equal(fastPlan.overlayFps, 15);
    assert.equal(fastPlan.dupFactor, 2);
    assert.equal(fastPlan.strategy, 'intentional_15_halfrate');

    const lowMemPlan = resolveHyperframesCadence({ renderMode: 'cinema', availableMemoryMb: 640 });
    assert.equal(lowMemPlan.overlayFps, 15);
    assert.equal(lowMemPlan.dupFactor, 2);
    assert.equal(lowMemPlan.strategy, 'intentional_15_halfrate');

    assert.notEqual(cinemaOk.overlayFps, 20);
    assert.notEqual(fastPlan.overlayFps, 20);
    console.log('✓ 1. Cadence planner enforces native 30fps / intentional 15fps (never 20fps)');
  }

  // 2. VP9 quality config defaults away from realtime / cpu-used=8
  {
    const draftCfg = resolveHyperframesVp9Config('draft');
    const stdCfg = resolveHyperframesVp9Config('standard');
    const highCfg = resolveHyperframesVp9Config('high');
    assert.equal(draftCfg.vp9Deadline, 'good');
    assert.equal(draftCfg.vp9CpuUsed, 4);
    assert.equal(stdCfg.vp9CpuUsed, 3);
    assert.equal(highCfg.vp9CpuUsed, 2);
    console.log('✓ 2. VP9 config defaults to good/cpu-used 4/3/2');
  }

  // 3. Balanced pre-render per-scene budgets protect later scenes
  {
    const plan = planBalancedPerSceneBudgets({
      sceneCount: 6,
      totalBudgetMs: 360_000,
      outroReserveMs: 45_000,
      maxClipsPerScene: 5,
    });
    assert.equal(plan.consistencyMode, 'balanced_per_scene');
    assert.equal(plan.scenePoolMs, 315_000);
    assert.equal(plan.perSceneBudgetMs, 52_500);
    assert.equal(plan.sceneUsedMs.length, 6);
    assert.equal(plan.sceneClipsUsed.length, 6);
    assert.ok(plan.perSceneClipCap >= 1 && plan.perSceneClipCap <= 5);
    console.log('✓ 3. Balanced pre-render per-scene budget planner splits fairly');
  }

  // 4. Ken Burns filter: aspect-preserving crop, clamped bounds, unsharp sharpening
  {
    const f1080 = buildSmoothSubpixelKenBurnsFilter(
      'zoom_in_punch',
      4.0,
      30,
      { width: 1920, height: 1080 },
      { shotIndex: 0, seed: 42, tiltEnabled: true, shakeEnabled: true }
    );
    assert.match(f1080, /crop='min\(iw,ih\*1\.777778\)':'min\(ih,iw\/1\.777778\)'/);
    assert.match(f1080, /min\(W,max\(0,/);
    assert.match(f1080, /min\(H,max\(0,/);
    assert.match(f1080, /unsharp=3:3:0\.35:3:3:0\.0/);

    const f720 = buildSmoothSubpixelKenBurnsFilter(
      'pan_right',
      4.0,
      30,
      { width: 1280, height: 720 },
      { shotIndex: 1, seed: 42 }
    );
    assert.match(f720, /crop='min\(iw,ih\*1\.777778\)':'min\(ih,iw\/1\.777778\)'/);
    assert.match(f720, /scale=1280:720:flags=lanczos/);
    assert.match(f720, /unsharp=3:3:0\.32:3:3:0\.0/);
    console.log('✓ 4. Ken Burns filter enforces aspect-safe crop, clamped perspective, and unsharp');
  }

  // 5. HyperFrames compositions include ambient hold motion, clean exit, and Devanagari typography rules
  {
    const ltHtml = buildLowerThirdCompositionHtml({
      lowerThird: { title: 'शेयर बाजार का बड़ा खुलासा', subtitle: '2024 रिपोर्ट' },
      durationSec: 2.5,
      width: 1920,
      height: 1080,
      holdAtEnd: false,
    });
    assert.match(ltHtml, /line-height:\s*1\.32/);
    assert.match(ltHtml, /text-rendering:\s*geometricPrecision/);
    assert.match(ltHtml, /tl\.to\('\.lt-wrap'/);
    assert.match(ltHtml, /sine\.inOut/);

    const dgHtml = buildDataGraphicCompositionHtml({
      dataGraphic: {
        type: 'bar_compare',
        title: 'बाजार में गिरावट',
        dataPoints: [
          { label: 'Q1', value: 120 },
          { label: 'Q2', value: 80 },
        ],
      },
      position: 'top_right',
      durationSec: 3.0,
      width: 1920,
      height: 1080,
      holdAtEnd: false,
    });
    assert.match(dgHtml, /sine\.inOut/);
    assert.match(dgHtml, /tl\.to\('#dg-card'/);

    const chHtml = buildChapterCardCompositionHtml({
      chapterNum: 2,
      label: 'अध्याय 2: पतन की शुरुआत',
      durationSec: 2.5,
      width: 1920,
      height: 1080,
      holdAtEnd: false,
    });
    assert.match(chHtml, /sine\.inOut/);
    assert.match(chHtml, /tl\.to\('\.ch-backdrop'/);

    const btHtml = buildBoldTextBeatCompositionHtml({
      headline: '₹40,000 करोड़ डूबे',
      subLabel: 'मुख्य तथ्य',
      durationSec: 2.5,
      width: 1920,
      height: 1080,
      holdAtEnd: false,
    });
    assert.match(btHtml, /sine\.inOut/);
    assert.match(btHtml, /tl\.to\('\.bt-card'/);

    const npHtml = buildNumberPopInCompositionHtml({
      event: {
        id: 'np_1',
        rawText: '₹1,500 Cr',
        displayValue: '₹1,500 Cr',
        contextLabel: 'नुकसान',
        sentiment: 'loss',
        sentimentTag: 'हानि',
        charIndex: 12,
        sfxKind: 'loss_thud',
        triggerSec: 0.5,
        durationSec: 2.0,
      },
      position: 'top_right',
      durationSec: 2.5,
      width: 1920,
      height: 1080,
      holdAtEnd: false,
    });
    assert.match(npHtml, /sine\.inOut/);
    assert.match(npHtml, /tl\.to\('\.np-card'/);
    console.log('✓ 5. HyperFrames compositions include ambient hold motion, clean exits, and Devanagari line-height');
  }

  // 6. Scene image quality module (dHash, duplicate detection, blank rejection, Lanczos3 upscale)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf_upgrade_test_'));
  try {
    const richA = path.join(tmpDir, 'rich_a.png');
    const richADup = path.join(tmpDir, 'rich_a_dup.png');
    const blankPng = path.join(tmpDir, 'blank.png');

    // Generate gradient SVG image with distinct texture
    const svgA = `<svg width="960" height="540" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#d4a754"/>
      </linearGradient></defs>
      <rect width="960" height="540" fill="url(#g)"/>
      <circle cx="280" cy="240" r="140" fill="#0f172a"/>
      <rect x="520" y="120" width="300" height="280" fill="#991b1b"/>
    </svg>`;
    await sharp(Buffer.from(svgA)).png().toFile(richA);
    fs.copyFileSync(richA, richADup);
    await sharp({
      create: { width: 640, height: 360, channels: 3, background: { r: 5, g: 5, b: 5 } },
    })
      .png()
      .toFile(blankPng);

    const hashA = await computeImageDHash(richA);
    assert.equal(hashA.length, 16);
    assert.equal(hammingDistanceHex(hashA, hashA), 0);

    const qaBlank = await inspectSceneImageQuality(blankPng);
    assert.equal(qaBlank.ok, false);
    assert.equal(qaBlank.blankOrBlack, true);

    const qaDup = await inspectSceneImageQuality(richADup, {
      expectedAspect: '16:9',
      existingHashes: [{ label: 'scene 1 shot A', dHash: hashA }],
    });
    assert.ok(qaDup.warnings.some((w) => w.includes('Perceptual duplicate')));

    const up = await ensureMinimumPlateResolution(richA, 1920, 1080);
    assert.equal(up.upscaled, true);
    assert.equal(up.method, 'lanczos3_unsharp');
    assert.equal(up.finalWidth, 1920);
    assert.equal(up.finalHeight, 1080);

    const upNoop = await ensureMinimumPlateResolution(richA, 1920, 1080);
    assert.equal(upNoop.upscaled, false);
    console.log('✓ 6. Image quality module detects duplicates/blanks and upscales sub-1080p plates');

    // 7. QA gate parsers + partial_fast transparency on a tiny synthetic MP4
    const freezeParsed = parseFreezeDetectStderr(
      '[freezedetect @ 0x1] lavfi.freezedetect.freeze_duration: 2.75\n[freezedetect @ 0x1] lavfi.freezedetect.freeze_duration: 0.90'
    );
    assert.equal(freezeParsed.freezeCount, 2);
    assert.equal(freezeParsed.maxFreezeSec, 2.75);
    assert.equal(parseFrameRateFraction('30/1'), 30);
    assert.equal(parseFrameRateFraction('2997/100'), 29.97);

    const mpDecStats = parseMpDecimateDuplicateStats(
      '[Parsed_mpdecimate_1] keep pts:0\n[Parsed_mpdecimate_1] drop pts:1\n[Parsed_mpdecimate_1] drop pts:2\n[Parsed_mpdecimate_1] keep pts:3'
    );
    assert.equal(mpDecStats.duplicateFramePct, 50);

    const sampleMp4 = path.join(tmpDir, 'sample.mp4');
    await execFileAsync('ffmpeg', [
      '-y', '-v', 'error',
      '-loop', '1', '-framerate', '30', '-t', '2.5', '-i', richA,
      '-f', 'lavfi', '-t', '2.5', '-i', 'sine=frequency=440:sample_rate=48000',
      '-vf', buildSmoothSubpixelKenBurnsFilter('slow_push', 2.5, 30, { width: 1280, height: 720 }),
      '-r', '30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '96k', '-shortest', sampleMp4,
    ]);

    const qaFast = await runPostRenderMp4QaGate(sampleMp4, { width: 1280, height: 720 }, { fastCheck: true });
    assert.equal(qaFast.metrics.qaMode, 'partial_fast');
    assert.equal(qaFast.metrics.resolutionVerified, true);
    assert.ok((qaFast.metrics.skippedChecks || []).includes('freezedetect'));
    assert.ok(qaFast.warnings.some((w) => w.includes('partial_fast')));

    const qaFull = await runPostRenderMp4QaGate(sampleMp4, { width: 1280, height: 720 }, { fastCheck: false });
    assert.equal(qaFull.metrics.qaMode, 'full');
    assert.equal(qaFull.metrics.resolutionVerified, true);
    assert.equal(qaFull.metrics.cadenceMismatch, false);
    assert.equal(typeof qaFull.metrics.maxFreezeSec, 'number');
    console.log(
      `✓ 7. QA gate full/partial_fast verified (nominal=${qaFull.metrics.nominalFps}fps, avg=${qaFull.metrics.avgFps}fps, dup=${qaFull.metrics.duplicateFramePct ?? 'n/a'}%, maxFreeze=${qaFull.metrics.maxFreezeSec}s)`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('\nALL RENDERING ENGINE UPGRADE TESTS PASSED');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
