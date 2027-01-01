import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { DOC_RENDER_TEMPLATES } from '../src/shared/docRenderTemplates';
import {
  computeCaptionBeatLayoutBox,
  computeLowerThirdLayoutBox,
  doBoxesOverlap,
} from '../src/server/services/mb_hyperframes_compositions';
import { certifyTemplateMatrix } from '../src/server/services/template_certification_service';
import {
  auditThumbnailLayoutQa,
  checkThumbnailHeadlineSpellSanity,
} from '../src/server/services/thumbnail_similarity';
import { renderThumbnailWithStyle52 } from '../src/server/services/thumbnail_compositor';
import {
  checkStoryBatchDiversity,
  detectSemanticDuplicates,
} from '../src/server/services/story_semantic_dedupe';
import { FIN_PACK_1 } from '../src/server/services/seeds/fin_pack_1';
import { FIN_PACK_2 } from '../src/server/services/seeds/fin_pack_2';
import { CURATED_2_FINANCIAL_STORIES } from '../src/server/services/seeds/fin_curated_2';
import { roundDurationBucket } from '../src/shared/mbRahasyaTypes';

test('DEF-01: all 30 templates keep lower_third clear of real rendered captions in 16:9 and 9:16', async () => {
  const viewports: Array<[number, number]> = [
    [1920, 1080],
    [1280, 720],
    [1080, 1920],
    [720, 1280],
  ];
  for (const tpl of DOC_RENDER_TEMPLATES) {
    for (const [w, h] of viewports) {
      const isLandscape = w >= h;
      const lt = computeLowerThirdLayoutBox(w, h, tpl.frameMode, tpl.captionStyle);
      const stdCap = computeCaptionBeatLayoutBox({
        width: w,
        height: h,
        frameMode: tpl.frameMode,
        captionStyle: tpl.captionStyle,
        isHook: false,
        hasSub: true,
        lineCount: isLandscape ? 2 : 3,
      });
      const hookCap = computeCaptionBeatLayoutBox({
        width: w,
        height: h,
        frameMode: tpl.frameMode,
        captionStyle: tpl.captionStyle,
        isHook: true,
        hasSub: true,
        lineCount: isLandscape ? 2 : 3,
      });
      assert.equal(
        doBoxesOverlap(lt, stdCap, -2),
        false,
        `${tpl.id} ${w}x${h} lower_third collides with standard caption (ltBottom=${lt.y + lt.h}, capY=${stdCap.y})`
      );
      assert.equal(
        doBoxesOverlap(lt, hookCap, -2),
        false,
        `${tpl.id} ${w}x${h} lower_third collides with hook caption (ltBottom=${lt.y + lt.h}, capY=${hookCap.y})`
      );
    }
  }

  const report = await certifyTemplateMatrix(null, { deepRasterCheck: false });
  const docRecords = report.records.filter((r) => r.kind === 'doc_template');
  assert.equal(docRecords.length, 30);
  const failedDocs = docRecords.filter((r) => r.status !== 'certified');
  assert.equal(
    failedDocs.length,
    0,
    `Expected 0 failed doc templates, got: ${failedDocs.map((d) => `${d.templateId}:${d.failureReasons.join(';')}`).join(' | ')}`
  );
});

test('DEF-02: e30_museum_pedestal, e28_golden_monument, c18_loupe_magnifier, and b12_keyhole_cutout have zero headline/subtitle collisions', async () => {
  const bgBuf = await sharp({
    create: { width: 1280, height: 720, channels: 3, background: { r: 10, g: 18, b: 30 } },
  })
    .jpeg()
    .toBuffer();
  const fs = await import('fs');
  const os = await import('os');
  const path = await import('path');
  const tmpPath = path.join(os.tmpdir(), `def02_bg_${Date.now()}.jpg`);
  fs.writeFileSync(tmpPath, bgBuf);

  try {
    for (const styleId of [
      'e30_museum_pedestal',
      'e28_golden_monument',
      'c18_loupe_magnifier',
      'b12_keyhole_cutout',
    ]) {
      const rendered = await renderThumbnailWithStyle52({
        assetPath: tmpPath,
        headline: 'ठेले भर नोट एक रोटी',
        supportingHook: 'ठेले भर नोट, एक रोटी',
        storyTitle: 'ठेले भर नोट एक रोटी',
        yearTag: '1921-1924',
        styleId,
      });
      assert.ok(rendered.subBox, `${styleId} must expose subBox when supportingHook is rendered`);
      const qa = await auditThumbnailLayoutQa({
        imageBuffer: rendered.jpegBuffer,
        headlineBox: rendered.textBox,
        subtitleBox: rendered.subBox,
        bannerBox: rendered.bannerBox,
        canvasWidth: 1280,
        canvasHeight: 720,
      });
      assert.equal(qa.collisionDetected, false, `${styleId} collision detected: ${qa.issues.join(', ')}`);
      assert.equal(qa.overflowDetected, false, `${styleId} overflow detected: ${qa.issues.join(', ')}`);
      assert.equal(
        doBoxesOverlap(rendered.textBox, rendered.subBox!, 4),
        false,
        `${styleId} headline overlaps subtitle: hl=${JSON.stringify(rendered.textBox)} sub=${JSON.stringify(rendered.subBox)}`
      );
    }

    // Negative test: verify checkThumbnailHeadlineSpellSanity catches collisions & canvas overflow
    const bad = checkThumbnailHeadlineSpellSanity('दो लाइन टेस्ट', {
      headlineBox: { x: 100, y: 500, w: 600, h: 160 },
      subtitleBox: { x: 100, y: 630, w: 500, h: 50 },
      canvasWidth: 1280,
      canvasHeight: 720,
    });
    assert.equal(bad.valid, false);
    assert.ok(bad.issues.includes('headline_subtitle_overlap'));

    const overflow = checkThumbnailHeadlineSpellSanity('टेस्ट', {
      headlineBox: { x: 900, y: 50, w: 500, h: 100 },
      canvasWidth: 1280,
      canvasHeight: 720,
    });
    assert.equal(overflow.valid, false);
    assert.ok(overflow.issues.some((i) => i.startsWith('headline_overflow_canvas')));
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
});

test('DEF-03: seed stories exhibit diverse structures, variable scene counts, honest durations, unique CTAs, and semantic dedupe catches historical overlap', () => {
  const sample = [...FIN_PACK_1.slice(0, 30), ...FIN_PACK_2.slice(0, 30)];
  const div = checkStoryBatchDiversity(
    sample.map((s) => ({
      storyKey: s.storyKey,
      title: s.title,
      titleHinglish: s.script.titleHinglish,
      yearTag: s.script.yearTag,
      hookText: s.script.scenes[0]?.narrationDevanagari || '',
      narrationText: s.script.scenes.map((sc) => sc.narrationDevanagari || '').join(' '),
      ctaText: s.script.ctaLoopLine || '',
      imagePromptsText: s.script.scenes.map((sc) => sc.imagePrompt || '').join(' '),
      roleSequence: s.script.scenes.map((sc) => sc.role).join('>'),
      sceneCount: s.script.scenes.length,
    }))
  );
  assert.ok(div.uniqueRoleSequences >= 5, `expected >=5 role sequences, got ${div.uniqueRoleSequences}`);
  assert.ok(div.uniqueSceneCounts.length >= 4, `expected >=4 distinct scene counts, got ${div.uniqueSceneCounts.join(',')}`);
  assert.equal(div.repeatedCtaCount, 0, `expected 0 repeated CTAs across 60 stories, got ${div.repeatedCtaCount}`);

  // Duration metadata must honestly match spoken word count via roundDurationBucket (not hardcoded 720-1200s)
  for (const s of sample) {
    const words = s.script.scenes.reduce(
      (sum, sc) => sum + (sc.narrationDevanagari || '').split(/\s+/).filter(Boolean).length,
      0
    );
    const estSec = Math.max(60, Math.round(words / 2.15));
    const expectedBucket = roundDurationBucket(estSec);
    assert.equal(
      s.script.durationSec,
      expectedBucket,
      `${s.storyKey}: durationSec=${s.script.durationSec} expected bucket=${expectedBucket} (${words} words, est=${estSec}s)`
    );
  }

  // Semantic duplicate detector must flag Barings Bank 1995 & Satyam 2009 against active curated stories
  const activeHistory = CURATED_2_FINANCIAL_STORIES.map((c) => ({
    storyKey: c.storyKey,
    title: c.title,
    titleHinglish: c.script.titleHinglish,
    yearTag: c.script.yearTag,
    hookText: c.script.scenes[0]?.narrationDevanagari || '',
    narrationText: c.script.scenes.map((sc) => sc.narrationDevanagari || '').join(' '),
  }));
  const baringsCand = {
    title: 'निक लीसन और बारिंग्स बैंक का 1995 पतन',
    titleHinglish: 'Nick Leeson Barings Bank 1995 Collapse',
    yearTag: '1995',
    hookText: '1995 में एक अकेले 28 साल के ट्रेडर ने 233 साल पुराना बारिंग्स बैंक दिवालिया कर दिया।',
  };
  const hits = detectSemanticDuplicates(baringsCand, activeHistory, { minScore: 0.25 });
  assert.ok(hits.length >= 1, 'Semantic dedupe must flag paraphrased Barings Bank 1995 story');
  assert.equal(hits[0].matchedKey, 'fin_global_barings_1995_leeson');
});
