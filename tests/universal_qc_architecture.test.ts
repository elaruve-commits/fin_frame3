import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createInMemoryPostgresDb } from '../src/server/db/database';
import {
  resolveQualityContractProfile,
  classifyNarrativeTone,
  listQualityContractProfiles,
} from '../src/shared/qualityContracts';
import {
  DOC_RENDER_TEMPLATE_MAP,
  isDocTemplateCompatibleWithTone,
} from '../src/shared/docRenderTemplates';
import {
  THUMBNAIL_STYLE_MAP,
  isThumbnailStyleCompatibleWithStory,
} from '../src/shared/thumbnailStyles52';
import { lintShotPrompt, lintScriptPrompts } from '../src/server/services/prompt_linter_service';
import {
  certifyTemplateMatrix,
  invalidateStaleTemplateCertifications,
  listTemplateCertifications,
} from '../src/server/services/template_certification_service';
import { evaluateCrossVideoDiversity } from '../src/server/services/cross_video_diversity_service';
import { inspectAssetWithVisionQc } from '../src/server/services/vision_qc_service';
import { runBoundedAssetRepairLoop } from '../src/server/services/qc_repair_engine';
import { getQcAnalyticsSummary, listHumanReviewQueue, resolveHumanReviewItem } from '../src/server/services/qc_analytics_service';
import { evaluatePublishEligibility } from '../src/server/services/publish_gate';
import {
  classifyFreezeVsSlowMotion,
  parseFreezeDetectEvents,
} from '../src/server/engines/mb_auto_qa_gate';
import { resolveContractRenderPlan } from '../src/server/engines/mb_render_plan';
import { cleanStoryTitleForThumbnail } from '../src/server/services/thumbnail_flagship_renderer';
import {
  buildOutroEndCardCompositionHtml,
  computeBoldTextCardLayoutBox,
  doBoxesOverlap,
} from '../src/server/services/mb_hyperframes_compositions';
import type { MBScriptBlueprint } from '../src/shared/mbRahasyaTypes';

async function createSampleImage(filePath: string, rgb: { r: number; g: number; b: number }): Promise<void> {
  // Generate smooth gradient texture so it isn't flagged as completely solid/blank
  const width = 1920;
  const height = 1080;
  const channels = 3;
  const buf = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * channels;
      buf[idx] = Math.min(255, Math.max(0, Math.round(rgb.r + (x / width) * 60)));
      buf[idx + 1] = Math.min(255, Math.max(0, Math.round(rgb.g + (y / height) * 55)));
      buf[idx + 2] = Math.min(255, Math.max(0, Math.round(rgb.b + (((x ^ y) & 31)))));
    }
  }
  await sharp(buf, { raw: { width, height, channels } }).jpeg({ quality: 92 }).toFile(filePath);
}

test('Quality Contracts enforce strict master resolution and isolate non-publishable preview drafts', () => {
  const profiles = listQualityContractProfiles();
  assert.equal(profiles.length, 4);

  const ytMaster = resolveQualityContractProfile('youtube_long_master');
  assert.equal(ytMaster.isPreviewOnly, false);
  assert.equal(ytMaster.publishEligible, true);
  assert.equal(ytMaster.minWidth, 1920);
  assert.equal(ytMaster.minHeight, 1080);
  assert.equal(ytMaster.requireCertifiedTemplates, true);

  const preview = resolveQualityContractProfile('studio_preview_draft');
  assert.equal(preview.isPreviewOnly, true);
  assert.equal(preview.publishEligible, false);

  // Strict master contract refuses silent fast-draft downgrade
  const enforcedPlan = resolveContractRenderPlan({
    qualityContractId: 'youtube_long_master',
    renderMode: 'fast',
    aspectRatio: '16:9',
    pipeResolution: { width: 1280, height: 720 },
  });
  assert.equal(enforcedPlan.effectiveRenderMode, 'cinema');
  assert.equal(enforcedPlan.dimensions.width, 1920);
  assert.equal(enforcedPlan.dimensions.height, 1080);
  assert.equal(enforcedPlan.isPreviewOnly, false);
});

test('Prompt Linter catches spatial contradictions, hallucination props, baked text, and anachronisms', () => {
  const res = lintShotPrompt({
    prompt:
      'Busy outdoor chai tapri street vendor next to a mahogany boardroom desk with a glowing wall calendar showing dates and newspaper front page with headlines saying "CRASH TODAY" and smartphone QR code',
    yearTag: '1992',
  });
  assert.equal(res.status, 'repaired');
  assert.equal(res.wasModified, true);
  const codes = new Set(res.issues.map((i) => i.code));
  assert.ok(codes.has('indoor_outdoor_contradiction'));
  assert.ok(codes.has('baked_text_directive'));
  assert.ok(codes.has('hallucination_prop_risk'));
  assert.ok(codes.has('historical_anachronism'));
  assert.ok(!/mahogany boardroom desk/i.test(res.sanitizedPrompt));
  assert.ok(!/CRASH TODAY/i.test(res.sanitizedPrompt));
});

test('Typography, thumbnail deduplication, outro no-freeze HTML, and tone compatibility guards hold', () => {
  // Duplicate headline & story title suppression
  const suppressed = cleanStoryTitleForThumbnail('UPI क्रांति: ₹20 लाख करोड़ का सफर | Finance Ki Files', 'UPI क्रांति');
  assert.equal(suppressed, undefined);
  const kept = cleanStoryTitleForThumbnail('कैसे भारत ने रियल-टाइम पेमेंट सिस्टम खड़ा किया', 'UPI ₹20L Crore');
  assert.ok(kept && kept.length > 10);

  // Outro HTML must keep min >=18px footer font and no truncated hold freeze
  const html = buildOutroEndCardCompositionHtml({
    variant: 'classic_vault',
    template: DOC_RENDER_TEMPLATE_MAP.executive_noir,
    width: 1920,
    height: 1080,
    durationSec: 4.5,
    ctaLine: 'Subscribe फॉर डेली रिसर्च',
    brandWordmark: 'FINANCE KI FILES',
    brandHandle: '@financekifiles',
    holdAtEnd: false,
  });
  assert.ok(html.includes('.out-foot'));
  assert.ok(/background:\s*rgba\(5,\s*8,\s*15,\s*0\.72\)/.test(html));

  // Bold text card safe box does not collide with landscape caption band (top >= 74%)
  const box = computeBoldTextCardLayoutBox(1920, 1080, 'upper_card');
  const captionBand = { x: 115, y: 799, w: 1690, h: 216 };
  assert.equal(doBoxesOverlap(box, captionBand), false);

  // Narrative tone compatibility rejects crisis/scam templates and forensic thumbnails on uplifting UPI story
  const tone = classifyNarrativeTone({
    title: 'UPI ने कैसे बदली डिजिटल इंडिया की तस्वीर',
    pillar: 'india_finance',
    hookMood: 'enthusiastic',
  });
  assert.equal(tone, 'uplifting_growth');
  assert.equal(isDocTemplateCompatibleWithTone(DOC_RENDER_TEMPLATE_MAP.crisis_thriller, tone), false);
  assert.equal(isDocTemplateCompatibleWithTone(DOC_RENDER_TEMPLATE_MAP.sovereign_broadsheet, tone), true);

  const cctv = THUMBNAIL_STYLE_MAP.c21_cctv_frame;
  assert.ok(cctv);
  const thumbCompat = isThumbnailStyleCompatibleWithStory(cctv, {
    title: 'UPI Digital India Success Story',
    pillar: 'india_finance',
    hookMood: 'enthusiastic',
  });
  assert.equal(thumbCompat.compatible, false);
});

test('Slow-motion-aware freeze detection distinguishes optical slow motion from genuine dead freezes', () => {
  const sampleStderr = [
    '[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 10.0',
    '[freezedetect @ 0x1] lavfi.freezedetect.freeze_end: 13.5',
    '[freezedetect @ 0x1] lavfi.freezedetect.freeze_duration: 3.5',
    '[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 42.0',
    '[freezedetect @ 0x1] lavfi.freezedetect.freeze_end: 47.0',
    '[freezedetect @ 0x1] lavfi.freezedetect.freeze_duration: 5.0',
  ].join('\n');

  const events = parseFreezeDetectEvents(sampleStderr);
  assert.equal(events.length, 2);

  const classified = classifyFreezeVsSlowMotion({
    events,
    duplicateFramePct: 8.5, // Low duplicate ratio confirms deliberate slow-motion pan
    slowMotionWindows: [{ startSec: 9.0, endSec: 15.0, label: 'Hero zoom slow-mo' }],
    maxFreezeSecAllowed: 2.0,
  });

  assert.equal(classified.slowMotionDetected, true);
  assert.equal(classified.intentionalSlowMotionEvents.length, 1);
  assert.equal(classified.genuineFreezeEvents.length, 1);
  assert.equal(classified.genuineMaxFreezeSec, 5.0);
});

test('Template Certification, Stale Invalidation, Diversity, Probabilistic Vision QC, Bounded Repair & Publish Gate on PGlite', async () => {
  const db = await createInMemoryPostgresDb({ seed: false });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc_arch_test_'));
  try {
    // 1. Run Certification Matrix & verify Stale Invalidation
    const certReport = await certifyTemplateMatrix(db, { deepRasterCheck: false });
    assert.equal(certReport.failedCount, 0);
    assert.equal(certReport.certifiedCount, 30 + 52 + 12 + 5);

    // Mutate stored hash for 1 template to simulate template code/spec change -> stale invalidation must trigger
    await db.run(
      `UPDATE template_certifications SET spec_version_hash = 'old_hash_000' WHERE asset_kind = 'doc_template' AND asset_id = 'executive_noir'`
    );
    const invalidated = await invalidateStaleTemplateCertifications(db);
    assert.ok(invalidated >= 1);
    const rowsAfter = await listTemplateCertifications(db);
    const noirRow = rowsAfter.find((r) => r.templateId === 'executive_noir' && r.kind === 'doc_template');
    assert.equal(noirRow?.status, 'stale');
    assert.equal(noirRow?.isStale, true);

    // Re-certify clears stale state
    const recert = await certifyTemplateMatrix(db, { deepRasterCheck: false });
    assert.equal(recert.failedCount, 0);

    // 2. Cross-video diversity validator across 8 axes
    await db.run(
      `INSERT INTO mb_render_manifest (
         job_id, story_id, status, motion_profile, template_id, opening_type, bgm_track_id,
         sfx_pack_id, accent_trim, transition_signature, thumbnail_style_id, outro_variant
       ) VALUES (?, ?, 'COMPLETED', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      'job_hist_1',
      '1',
      'ken_burns_classic',
      'sovereign_dossier',
      'question_card',
      'bgm_01_tension.mp3',
      'sfx_clean',
      '#D99B32',
      'fade,smoothleft',
      'split_crimson_vault',
      'cta_subscribe'
    );
    const sameRepeat = await evaluateCrossVideoDiversity(db, {
      templateId: 'sovereign_dossier',
      motionProfile: 'ken_burns_classic',
      openingType: 'question_card',
      outroVariant: 'cta_subscribe',
      bgmTrackId: 'bgm_01_tension.mp3',
      transitionSignature: 'fade,smoothleft',
      thumbnailStyleId: 'split_crimson_vault',
    });
    assert.ok(sameRepeat.diversityScore < 65);
    assert.ok(sameRepeat.warnings.length > 0);

    const distinctEpisode = await evaluateCrossVideoDiversity(db, {
      templateId: 'executive_noir',
      motionProfile: 'dolly_zoom_drama',
      openingType: 'metric_counter_open',
      outroVariant: 'series_tease',
      bgmTrackId: 'bgm_14_uplift_horizon.mp3',
      transitionSignature: 'wipeup,dissolve',
      thumbnailStyleId: 'minimal_gold_emblem',
    });
    assert.equal(distinctEpisode.passed, true);
    assert.equal(distinctEpisode.diversityScore, 100);

    // 3. Probabilistic Vision QC + Bounded Repair Loop
    const imgBad = path.join(tmpDir, 'bad.jpg');
    const imgFixed = path.join(tmpDir, 'fixed.jpg');
    await createSampleImage(imgBad, { r: 60, g: 55, b: 50 });
    await createSampleImage(imgFixed, { r: 40, g: 80, b: 120 });

    // Seed an asset + script + render job to test repair + review queue + publish gate
    await db.run(
      `INSERT INTO mb_visual_assets (asset_key, title, source, file_path, mime_type, script_id)
       VALUES (?, ?, 'generated', ?, 'image/jpeg', 99)`,
      'story_99_s1_a',
      'Scene 1 Shot A',
      imgBad
    );

    let callCount = 0;
    const repairSuccess = await runBoundedAssetRepairLoop({
      db,
      filePath: imgBad,
      prompt: 'Chai stall street vendor next to wall calendar showing dates',
      componentRef: 'story_99_s1_a',
      scriptId: 99,
      contractId: 'youtube_long_master',
      visionEvaluator: async () => {
        callCount++;
        if (callCount === 1) {
          return {
            verdict: 'defect',
            confidence: 0.93,
            defects: ['baked_text', 'spatial_contradiction'],
            promptMatchScore: 40,
            anatomyOk: true,
            bakedTextDetected: true,
            spatialCoherenceOk: false,
            characterConsistent: true,
            reasoning: 'Garbled calendar letters in open sky',
          };
        }
        return {
          verdict: 'pass',
          confidence: 0.95,
          defects: [],
          promptMatchScore: 96,
          anatomyOk: true,
          bakedTextDetected: false,
          spatialCoherenceOk: true,
          characterConsistent: true,
          reasoning: 'Clean outdoor photography with zero artifacts',
        };
      },
      regenerateAssetFn: async ({ repairedPrompt }) => {
        assert.ok(!/wall calendar/i.test(repairedPrompt));
        return { filePath: imgFixed };
      },
    });
    assert.equal(repairSuccess.passed, true);
    assert.equal(repairSuccess.finalStatus, 'passed');
    assert.equal(repairSuccess.attemptsUsed, 1);

    // Uncertain Vision QC finding (0.68 confidence -> human_review queue) blocks publish until approved
    const uncertainEval = await inspectAssetWithVisionQc({
      db,
      filePath: imgFixed,
      prompt: 'clean outdoor chai stall',
      contractId: 'youtube_long_master',
      entityId: 'story_99_s1_a',
      scriptId: 99,
      jobId: 'job_qc_99',
      visionEvaluator: async () => ({
        verdict: 'defect',
        confidence: 0.68,
        defects: ['anatomy_artifact'],
        promptMatchScore: 76,
        anatomyOk: false,
        bakedTextDetected: false,
        spatialCoherenceOk: true,
        characterConsistent: true,
        reasoning: 'Slight hand ambiguity in mid-ground',
      }),
    });
    assert.equal(uncertainEval.disposition, 'human_review');
    assert.ok(uncertainEval.reviewQueueId);

    // Exhausted repair NEVER bypasses silently
    const exhausted = await runBoundedAssetRepairLoop({
      db,
      filePath: imgBad,
      prompt: 'boardroom discussion',
      componentRef: 'story_99_s2_a',
      scriptId: 99,
      jobId: 'job_qc_exhausted',
      contractId: 'youtube_long_master',
      visionEvaluator: async () => ({
        verdict: 'defect',
        confidence: 0.95,
        defects: ['anatomy_artifact'],
        promptMatchScore: 30,
        anatomyOk: false,
        bakedTextDetected: false,
        spatialCoherenceOk: true,
        characterConsistent: true,
        reasoning: 'Six fingers persist',
      }),
      regenerateAssetFn: async () => ({ filePath: imgBad }),
    });
    assert.equal(exhausted.passed, false);
    assert.equal(exhausted.finalStatus, 'exhausted');
    assert.equal(exhausted.attemptsUsed, 2);

    // 4. Publish Gate blocks preview drafts AND pending human review items, then unblocks after approval
    await db.run(
      `INSERT INTO render_jobs (
         job_id, job_type, status, progress, format, theme, output_path,
         input_manifest, quality_contract_id, is_preview_only, validation_report
       ) VALUES (?, 'mb_rahasya_video', 'COMPLETED', 100, 'landscape', 'dalal_indigo', ?, '{"scriptId":99}'::jsonb, 'studio_preview_draft', TRUE, ?::jsonb)`,
      'job_preview_block',
      imgFixed,
      JSON.stringify({ scriptId: 99, qualityContractId: 'studio_preview_draft', isPreviewOnly: true })
    );
    const prevGate = await evaluatePublishEligibility(db, {
      jobId: 'job_preview_block',
      scriptId: 99,
      platform: 'youtube',
    });
    assert.ok(prevGate.hardBlockers.some((b) => b.code === 'preview_not_publishable'));
    assert.ok(prevGate.hardBlockers.some((b) => b.code === 'pending_human_qc_review'));

    // Human reviewer approves item -> removes pending_human_qc_review block
    const queueItems = await listHumanReviewQueue(db, 'pending');
    assert.ok(queueItems.length >= 1);
    for (const qItem of queueItems) {
      await resolveHumanReviewItem(db, { id: qItem.id, decision: 'approved', reviewerNote: 'Verified clean' });
    }

    const analytics = await getQcAnalyticsSummary(db);
    assert.ok(analytics.certifications.certified >= 99);
    assert.ok(analytics.repairs.totalAttempts >= 3);
    assert.equal(analytics.reviewQueue.pending, 0);
    assert.ok(analytics.reviewQueue.approved >= 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await db.close();
  }
});

test('lintScriptPrompts preserves user prompt values untouched while flagging fixes cleanly', () => {
  const originalPrompt = 'Open air market next to office wall calendar and newspaper front page';
  const bp = {
    title: 'Market Check',
    epic: 'india',
    pillar: 'india_finance',
    sourceType: 'curated',
    language: 'hi',
    durationSec: 180,
    hookMood: 'question',
    selectedHookIndex: 0,
    themeId: 'dalal_indigo',
    yearTag: '1998',
    hooks: [{ index: 0, label: 'H', spokenLine: 'Test', mood: 'question' }],
    scenes: [
      {
        sceneIndex: 1,
        role: 'hook',
        label: 'S1',
        narrationLine: 'Test narration',
        onScreenCaption: 'Test caption',
        imagePrompt: originalPrompt,
        durationSec: 6,
      },
    ],
  } as unknown as MBScriptBlueprint;

  const summary = lintScriptPrompts(bp);
  assert.equal(summary.totalChecked, 1);
  assert.equal(summary.repairedCount, 1);
  assert.equal(bp.scenes[0].imagePrompt, originalPrompt);
});
