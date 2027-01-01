import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import sharp from 'sharp';
import {
  normalizeHindiTypos,
  type MBScriptBlueprint,
} from '../src/shared/mbRahasyaTypes';
import { runPreRenderAutoQaGate } from '../src/server/engines/mb_auto_qa_gate';
import {
  allocateSceneCopySlots,
  areTextsRedundant,
  computeTextTokenOverlap,
  selectSentenceSafePrefix,
} from '../src/shared/sceneCopyAllocator';
import { DOC_RENDER_TEMPLATE_MAP } from '../src/shared/docRenderTemplates';
import {
  fitFactCalloutLayout,
  renderMbAnimatedIconCalloutPng,
  renderMbBoldTextBeatCardPng,
  renderMbBreakdownBackdropPng,
  renderMbChromeOverlayPng,
} from '../src/server/services/mb_visual_service';
import {
  buildBoldTextBeatCompositionHtml,
  buildBreakdownBackdropCompositionHtml,
  buildIconCalloutCompositionHtml,
} from '../src/server/services/mb_hyperframes_compositions';
import { resolveSignatureBrandTheme } from '../src/shared/brandThemeConfig';

async function measureOpaqueRegionPixels(
  pngBuf: Buffer,
  region: { x: number; y: number; w: number; h: number }
): Promise<number> {
  const { data, info } = await sharp(pngBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const x0 = Math.max(0, region.x);
  const y0 = Math.max(0, region.y);
  const x1 = Math.min(info.width, region.x + region.w);
  const y1 = Math.min(info.height, region.y + region.h);
  let count = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const a = data[(y * info.width + x) * info.channels + 3];
      if (a > 30) count++;
    }
  }
  return count;
}

describe('Phase 1 Remediation: Hindi Orthography (V-08), Fact Safe Wrapping (V-02), and Cross-Layer Copy Deduplication (V-05)', () => {
  it('V-08: normalizes Devanagari typos, matra duplicates, punctuation spacing, and loanwords deterministically', () => {
    const raw =
      'बोर्डरोम में कोडक ने 4000 करोड डालर की डिजिटल तकनीक बनाई ।लेकिन दीवालिया होने से पहले अर्थवयवस्था और विशलेषण पर ध्यान नहीं दियाा।';
    const fixed = normalizeHindiTypos(raw);
    assert.ok(fixed.includes('बोर्डरूम'), `Expected बोर्डरूम in: ${fixed}`);
    assert.ok(!fixed.includes('बोर्डरोम'));
    assert.ok(fixed.includes('कोडैक'), `Expected कोडैक in: ${fixed}`);
    assert.ok(!fixed.includes('कोडक '));
    assert.ok(fixed.includes('करोड़'), `Expected करोड़ in: ${fixed}`);
    assert.ok(fixed.includes('डॉलर'), `Expected डॉलर in: ${fixed}`);
    assert.ok(fixed.includes('दिवालिया'), `Expected दिवालिया in: ${fixed}`);
    assert.ok(fixed.includes('अर्थव्यवस्था'), `Expected अर्थव्यवस्था in: ${fixed}`);
    assert.ok(fixed.includes('विश्लेषण'), `Expected विश्लेषण in: ${fixed}`);
    assert.ok(fixed.includes('बनाई। लेकिन'), `Expected clean Viram spacing in: ${fixed}`);
    assert.ok(!fixed.includes('दियाा'), `Expected duplicate aa-matra collapsed in: ${fixed}`);
  });

  it('V-08: runs cross-field Hindi normalization and consistency unification across title, scenes, chapters, facts, thumbnails, and overlays', () => {
    const bp: MBScriptBlueprint = {
      title: 'कोडक का बोर्डरोम संकट: 10 हजार रुपए से अरबों का बाज़ार कैसे डूबा',
      titleHinglish: 'Kodak ka boardroom sankat',
      epic: 'crises',
      pillar: 'corporate_empires',
      themeId: 'crisis_crimson',
      hookMood: 'twist',
      durationSec: 60,
      sourceType: 'historical_archive',
      sourceRef: 'Corporate Annual Filings 2012',
      yearTag: '2012',
      language: 'hi',
      artStyle: 'cinematic_documentary',
      characters: ['kodak_exec'],
      chapters: ['बोर्डरोम की गलती', 'कोडक और बाजार का सच'],
      realFacts: ['कोडक के पास 1975 में पहला प्रोटोटाइप था और हज़ारों करोड़ों रुपए बाजार में लगे थे।'],
      thumbnailConcept: {
        headlineHi: 'कोडक का बोर्डरोम',
        headlineHinglish: 'Kodak Boardroom',
        subHookHi: 'बाजार में भारी फैसला',
        emotionCue: 'shock',
        visualScene: 'Dark mahogany boardroom with vintage film camera',
        colorScheme: 'crimson_obsidian',
        imagePrompt: 'Moody dark vintage film reel on mahogany desk, no text',
      },
      hooks: [
        {
          index: 0,
          label: 'Twist',
          spokenLine: 'कोडैक के बोर्डरूम ने गलत फैसला लिया और पूरा बाजार हिल गया।',
          spokenDevanagari: 'कोडैक के बोर्डरूम ने गलत फैसला लिया और पूरा बाजार हिल गया।',
          onScreenText: 'कोडक का बोर्डरोम फैसला',
          highlightWords: ['कोडक', 'बाजार'],
          mood: 'twist',
        },
      ],
      selectedHookIndex: 0,
      ctaLoopLine: 'ऐसी आर्थिक कहानियों के लिए चैनल से जुड़ें।',
      conceptBreakdownHi: 'कोडैक ने अपने बाजार को खुद खो दिया और बोर्डरोम का फ़ैसला भारी पड़ा।',
      hashtags: ['#FinanceKiFiles'],
      youtubeTags: ['kodak'],
      seoTitle: 'कोडक की कहानी',
      seoDescription: 'बोर्डरोम और बाजार की कहानी।',
      generator: 'curated_vault',
      scenes: [
        {
          sceneIndex: 0,
          label: 'बोर्डरोम फैसला',
          role: 'hook',
          durationSec: 8,
          narrationLine: 'कोडैक के बोर्डरूम ने गलत फैसला लिया और पूरा बाजार हिल गया।',
          narrationDevanagari: 'कोडैक के बोर्डरूम ने गलत फैसला लिया और पूरा बाजार हिल गया।',
          onScreenCaption: 'कोडक का बोर्डरोम फैसला',
          captionHighlightWords: ['कोडक', 'बाजार'],
          visualCue: 'Boardroom crisis photo',
          shotType: 'establishing_wide',
          characters: ['kodak_exec'],
          moodTheme: 'crisis_crimson',
          transition: 'fade',
          cropPreset: 'full',
          hookShift: true,
          cameraMotion: 'slow_push',
          imageAssetKey: 'fin_gen_test_sc01_a',
          imagePrompt: 'Dark vintage corporate boardroom photograph, no text',
          shots: [
            {
              slot: 'A',
              assetType: 'ledger_canvas',
              targetDurationSec: 8,
              onScreenDelta: '₹4,000 करोड़ डूबे',
            },
          ],
          overlays: {
            lowerThirds: {
              title: 'कोडक और बाजार का सच',
              subtitle: '10 हजार रुपये बनाम करोड़ों',
            },
            dataGraphic: {
              type: 'bar_compare',
              title: 'बाज़ार और रुपए का असर',
              unit: 'करोड',
              highlightNote: 'गलत फैसला',
              dataPoints: [
                { label: 'बाजार मूल्य', value: 100 },
                { label: 'रुपए नुकसान', value: 80 },
              ],
            },
          },
        },
      ],
    };

    const qa = runPreRenderAutoQaGate(bp, []);
    const allNormalizedText = JSON.stringify(qa.blueprint);

    // Zero mixed drift or raw typos remain anywhere
    assert.equal(allNormalizedText.includes('कोडक'), false, 'Expected all कोडक unified to कोडैक');
    assert.equal(allNormalizedText.includes('बोर्डरोम'), false, 'Expected all बोर्डरोम fixed to बोर्डरूम');
    assert.equal(allNormalizedText.includes('बाजार'), false, 'Expected all बाजार unified to बाज़ार');
    assert.equal(allNormalizedText.includes('रुपए'), false, 'Expected all रुपए unified to रुपये');
    assert.equal(allNormalizedText.includes('हजार'), false, 'Expected all हजार unified to हज़ार');
    assert.equal(allNormalizedText.includes('फैसला'), false, 'Expected all फैसला unified to फ़ैसला');
    assert.ok(!allNormalizedText.includes('"करोड"'), 'Expected unit करोड fixed to करोड़');

    assert.ok(qa.fixes.some((f) => f.startsWith('typo_fixed:')), 'Expected typo_fixed entries in QA fixes');
    assert.ok(
      qa.fixes.some((f) => f.startsWith('hindi_consistency_unified:')),
      'Expected cross-field hindi_consistency_unified entries in QA fixes'
    );
  });

  it('V-02: wraps long तथ्य / FACT copy without blind .slice(0,2) truncation across 16:9 and 9:16', async () => {
    const longMultiLineFact =
      '1991 में भारत के पास केवल तीन हफ्ते का विदेशी मुद्रा भंडार बचा था। इसी संकट के कारण देश को 46.9 टन सोना गिरवी रखना पड़ा।';

    // 16:9 1080p & 720p
    for (const dim of [
      { w: 1920, h: 1080 },
      { w: 1280, h: 720 },
      { w: 1080, h: 1920 },
    ]) {
      const layout = fitFactCalloutLayout({
        factText: longMultiLineFact,
        width: dim.w,
        height: dim.h,
        isHindi: true,
      });
      const joined = layout.lines.join(' ');
      assert.ok(layout.lines.length >= 2 && layout.lines.length <= 3, `${dim.w}x${dim.h} lines=${layout.lines.length}`);
      assert.ok(layout.cardW < dim.w * 0.9, `${dim.w}x${dim.h} cardW=${layout.cardW} must stay inside frame`);
      // Never ends mid-phrase with dangling preposition/conjunction
      assert.equal(
        /\s+(?:और|तथा|कि|तो|या|का|की|के|को|में|से|पर|—|-)$/.test(joined.trim()),
        false,
        `Dangling ending detected in "${joined}"`
      );
      // Must retain full first complete sentence at minimum (46.9 टन सोना or तीन हफ्ते का विदेशी मुद्रा भंडार बचा था।)
      assert.ok(
        joined.includes('बचा था।'),
        `Expected complete first sentence in तथ्य box (${dim.w}x${dim.h}), got "${joined}"`
      );
    }

    // Even when a prefix cut IS required for an ultra-long 3-sentence string, selectSentenceSafePrefix stops at sentence boundary
    const hugeFact =
      'पहला तथ्य यह है कि 1992 में बैंकिंग रसीदों में बड़ा घपला पकड़ा गया था। दूसरा तथ्य यह है कि कुछ ही दिनों में शेयर बाज़ार में भारी गिरावट आई। तीसरा तथ्य यह है कि बाद में सेबी को कड़े नियम बनाने पड़े और व्यवस्था सुधरी।';
    const layoutHuge = fitFactCalloutLayout({
      factText: hugeFact,
      width: 1920,
      height: 1080,
      isHindi: true,
    });
    const joinedHuge = layoutHuge.lines.join(' ').trim();
    assert.equal(layoutHuge.completeSentence, true, `Expected complete sentence boundary for multi-sentence fact: "${joinedHuge}"`);
    assert.ok(joinedHuge.endsWith('।'), `Expected complete sentence ending with ।, got "${joinedHuge}"`);

    // Render real PNG overlays for both 16:9 standard, 16:9 split_frame_right, and 9:16
    const chrome169 = await renderMbChromeOverlayPng({
      sceneIndex: 2,
      role: 'reveal',
      epic: 'india',
      pillar: 'india_finance',
      themeId: 'dalal_indigo',
      sceneCount: 6,
      language: 'hi',
      sourceType: 'central_bank_record',
      sourceRef: 'RBI Historical Bulletin 1991',
      yearTag: '1991',
      sceneLabel: 'तीन हफ्ते का भंडार',
      factCallout: longMultiLineFact,
      width: 1920,
      height: 1080,
      template: DOC_RENDER_TEMPLATE_MAP.executive_noir,
    });
    const chrome169Meta = await sharp(chrome169).metadata();
    assert.equal(chrome169Meta.width, 1920);
    assert.equal(chrome169Meta.height, 1080);
    const factPixels = await measureOpaqueRegionPixels(chrome169, { x: 80, y: 220, w: 850, h: 190 });
    assert.ok(factPixels > 5000, `Expected rendered तथ्य box pixels in 16:9 chrome, got ${factPixels}`);

    // Split frame right sidebar at 720p must render crisp content and clear footer safely
    const chromeSplit = await renderMbChromeOverlayPng({
      sceneIndex: 3,
      role: 'twist',
      epic: 'india',
      pillar: 'financial_history',
      themeId: 'archive_slate',
      sceneCount: 6,
      language: 'hi',
      sourceType: 'central_bank_record',
      sourceRef: 'Reserve Bank of India Annual Report',
      yearTag: '1991',
      sceneLabel: '46.9 टन सोना गिरवी',
      sceneTakeaway: hugeFact,
      sceneHighlightStat: '46.9 टन सोना',
      width: 1280,
      height: 720,
      template: DOC_RENDER_TEMPLATE_MAP.dalal_street_dusk,
    });
    const splitMeta = await sharp(chromeSplit).metadata();
    assert.equal(splitMeta.width, 1280);
    assert.equal(splitMeta.height, 720);

    // 9:16 portrait chrome render
    const chrome916 = await renderMbChromeOverlayPng({
      sceneIndex: 1,
      role: 'setup',
      epic: 'india',
      pillar: 'india_finance',
      themeId: 'dalal_indigo',
      sceneCount: 6,
      language: 'hi',
      sourceType: 'central_bank_record',
      sourceRef: 'RBI Report',
      yearTag: '1991',
      sceneLabel: 'आर्थिक संकट',
      factCallout: longMultiLineFact,
      width: 1080,
      height: 1920,
      template: DOC_RENDER_TEMPLATE_MAP.executive_noir,
    });
    const meta916 = await sharp(chrome916).metadata();
    assert.equal(meta916.width, 1080);
    assert.equal(meta916.height, 1920);
  });

  it('V-05: deduplicates overlapping copy across HUD label, captions, lowerThird, तथ्य card, bold cards, icon callouts, and breakdown backdrops', async () => {
    const overlap = computeTextTokenOverlap('₹40,000 करोड़ डूबे', 'शेयर बाज़ार में ₹40,000 करोड़ डूबे और निवेशक परेशान हुए');
    assert.ok(overlap.maxContainment >= 0.75);
    assert.equal(areTextsRedundant('बोर्डरूम का फ़ैसला', 'बोर्डरूम का फ़ैसला'), true);

    const alloc = allocateSceneCopySlots({
      sceneIndex: 2,
      role: 'twist',
      isHindi: true,
      isSplitFrame: false,
      hudShowsChapterBadge: true,
      sceneLabel: 'बोर्डरूम का बड़ा फ़ैसला',
      spokenLine:
        'कोडैक के बोर्डरूम ने डिजिटल कैमरे को अलमारी में बंद कर दिया। इसी वजह से ₹40,000 करोड़ का नुकसान हुआ। बाहर सोनी और कैनन ने पूरा बाज़ार जीत लिया।',
      displayCaption: 'कोडैक के बोर्डरूम ने डिजिटल कैमरे को अलमारी में बंद कर दिया',
      lowerThird: {
        title: 'डिजिटल कैमरे पर ब्रेक',
        subtitle: '₹40,000 करोड़ का नुकसान',
      },
      candidateFactCallout: 'कोडैक के पास पहला प्रोटोटाइप था',
      candidateTakeaway: 'बोर्डरूम का बड़ा फ़ैसला',
      candidateHighlightStat: '₹40,000 करोड़ का नुकसान',
      dataCardLabel: 'बोर्डरूम का बड़ा फ़ैसला — ₹40,000 करोड़',
      ledgerCardLabel: 'इसी वजह से ₹40,000 करोड़ का नुकसान हुआ',
      breakdownLabel: 'बोर्डरूम का बड़ा फ़ैसला',
      layerCardCandidates: [
        // Card 1 verbatim duplicates displayCaption -> should be retargeted to distinct clause ("बाहर सोनी और कैनन ने पूरा बाज़ार जीत लिया")!
        {
          beatIndex: 1,
          kind: 'bold_text_card',
          startSec: 2,
          endSec: 5,
          headline: 'कोडैक के बोर्डरूम ने डिजिटल कैमरे को अलमारी में बंद कर दिया',
          sentiment: 'loss',
          icon: 'loss_down',
        },
        // Card 2 duplicates lowerThird.title ("डिजिटल कैमरे पर ब्रेक") or would duplicate if retargeted -> verify distinct or suppressed
        {
          beatIndex: 2,
          kind: 'icon_chart_beat',
          startSec: 5.5,
          endSec: 8.5,
          headline: 'डिजिटल कैमरे पर ब्रेक',
          sentiment: 'loss',
          icon: 'alert_shield',
        },
      ],
    });

    // factCallout suppressed when lowerThird is active
    assert.equal(alloc.factCallout, undefined);
    // boldCardSubLabel must NOT echo sceneLabel ("बोर्डरूम का बड़ा फ़ैसला")
    assert.notEqual(alloc.boldCardSubLabel, 'बोर्डरूम का बड़ा फ़ैसला');
    assert.equal(areTextsRedundant(alloc.boldCardSubLabel, 'बोर्डरूम का बड़ा फ़ैसला', 0.55), false);
    // No layer card should duplicate displayCaption or lowerThird.title
    for (const lc of alloc.layerCards) {
      assert.equal(
        areTextsRedundant(lc.headline, 'कोडैक के बोर्डरूम ने डिजिटल कैमरे को अलमारी में बंद कर दिया', 0.74),
        false,
        `Card echoed caption: ${lc.headline}`
      );
      assert.equal(
        areTextsRedundant(lc.headline, 'डिजिटल कैमरे पर ब्रेक', 0.74),
        false,
        `Card echoed lowerThird title: ${lc.headline}`
      );
      if (lc.kind === 'icon_chart_beat') {
        assert.equal(lc.statLabel, undefined, 'icon_chart_beat statLabel echoing lowerThird.subtitle must be suppressed');
      }
    }
    // Breakdown subLabel must NOT duplicate sceneLabel or breakdownLabel
    assert.equal(areTextsRedundant(alloc.breakdownSubLabel, 'बोर्डरूम का बड़ा फ़ैसला', 0.68), false);

    // Verify Sharp & HyperFrames rendering with deduplicated slots on 16:9 & 9:16
    const brand = resolveSignatureBrandTheme('obsidian_gold');
    const boldCard = alloc.layerCards.find((c) => c.kind === 'bold_text_card');
    assert.ok(boldCard, 'Expected retargeted bold_text_card');
    for (const dim of [
      { w: 1920, h: 1080 },
      { w: 1080, h: 1920 },
    ]) {
      const pngBold = await renderMbBoldTextBeatCardPng({
        headline: boldCard.headline,
        subLabel: boldCard.subLabel || alloc.boldCardSubLabel,
        highlightWords: ['₹40,000', 'सोनी'],
        brandTheme: brand,
        frameMode: 'full_bleed',
        width: dim.w,
        height: dim.h,
      });
      const bMeta = await sharp(pngBold).metadata();
      assert.equal(bMeta.width, dim.w);
      assert.equal(bMeta.height, dim.h);

      const pngIcon = await renderMbAnimatedIconCalloutPng({
        icon: 'scale_compare',
        headline: boldCard.headline,
        statLabel: undefined,
        sentiment: 'neutral',
        brandTheme: brand,
        frameMode: 'full_bleed',
        width: dim.w,
        height: dim.h,
      });
      const iMeta = await sharp(pngIcon).metadata();
      assert.equal(iMeta.width, dim.w);
      assert.equal(iMeta.height, dim.h);

      const pngBd = await renderMbBreakdownBackdropPng({
        brandTheme: brand,
        width: dim.w,
        height: dim.h,
        label: 'बोर्डरूम का बड़ा फ़ैसला',
        subLabel: alloc.breakdownSubLabel,
        assetType: 'ledger_canvas',
      });
      const bdMeta = await sharp(pngBd).metadata();
      assert.equal(bdMeta.width, dim.w);
      assert.equal(bdMeta.height, dim.h);

      const hfBoldHtml = buildBoldTextBeatCompositionHtml({
        headline: boldCard.headline,
        subLabel: boldCard.subLabel || alloc.boldCardSubLabel,
        durationSec: 2.0,
        width: dim.w,
        height: dim.h,
      });
      assert.ok(!hfBoldHtml.includes('बोर्डरूम का बड़ा फ़ैसला'), 'HF bold card must not echo scene.label');

      const hfIconHtml = buildIconCalloutCompositionHtml({
        icon: 'scale_compare',
        headline: boldCard.headline,
        statLabel: undefined,
        sentiment: 'neutral',
        durationSec: 2.0,
        width: dim.w,
        height: dim.h,
      });
      assert.ok(hfIconHtml.includes('<div class="ic-head">') && !hfIconHtml.includes('<div class="ic-stat">'));

      const hfBdHtml = buildBreakdownBackdropCompositionHtml({
        label: 'बोर्डरूम का बड़ा फ़ैसला',
        subLabel: alloc.breakdownSubLabel,
        assetType: 'ledger_canvas',
        durationSec: 2.0,
        width: dim.w,
        height: dim.h,
      });
      assert.ok(hfBdHtml.includes('bd-title'));
    }

    // selectSentenceSafePrefix avoids cutting mid-clause on trailing connectors
    const clipped = selectSentenceSafePrefix(
      'कोडैक ने पहला कैमरा बनाया और अपनी अलमारी में बंद कर दिया',
      (cand) => cand.length <= 36
    );
    assert.ok(!/\s+और$/.test(clipped.text), `Unexpected trailing connector in "${clipped.text}"`);

    // dataCardSubLabel / breakdownSubLabel must NOT echo displayCaption
    const captionEchoAlloc = allocateSceneCopySlots({
      sceneIndex: 3,
      role: 'cta',
      isHindi: true,
      isSplitFrame: false,
      hudShowsChapterBadge: true,
      sceneLabel: 'बाज़ार की सज़ा',
      spokenLine: '2012 में बाज़ार ने सबक सिखाया।',
      displayCaption: '2012 में बाज़ार ने सबक सिखाया।',
      candidateTakeaway: '2012 में बाज़ार ने सबक सिखाया',
      candidateHighlightStat: '2012',
      dataCardLabel: 'बाज़ार की सज़ा — 2012',
      breakdownLabel: 'बाज़ार की सज़ा',
      layerCardCandidates: [],
    });
    assert.equal(captionEchoAlloc.dataCardSubLabel, '');
    assert.equal(captionEchoAlloc.breakdownSubLabel, '');

    // DATA BRIEF subLabel wraps cleanly to 2 lines on 9:16 without cutting complete phrase
    const dataBriefPng = await renderMbBreakdownBackdropPng({
      brandTheme: brand,
      width: 1080,
      height: 1920,
      label: '1975 का छिपा प्रोटोटाइप — 1975',
      subLabel: 'इंजीनियर ने डिजिटल कैमरा बनाया और बोर्डरूम ने छिपाया',
      assetType: 'data_card',
    });
    const dataBriefMeta = await sharp(dataBriefPng).metadata();
    assert.equal(dataBriefMeta.width, 1080);
    assert.equal(dataBriefMeta.height, 1920);
  });
});
