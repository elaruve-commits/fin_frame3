import test from 'node:test';
import assert from 'node:assert/strict';
import { DOC_RENDER_TEMPLATES } from '../../shared/docRenderTemplates';
import { DEFAULT_SIGNATURE_BRAND_THEME } from '../../shared/brandThemeConfig';
import {
  buildBoldTextBeatCompositionHtml,
  buildBreakdownBackdropCompositionHtml,
  buildCaptionBeatWords,
  buildCaptionTrackCompositionHtml,
  buildChapterCardCompositionHtml,
  buildDataGraphicCompositionHtml,
  buildIconCalloutCompositionHtml,
  buildLowerThirdCompositionHtml,
  buildNumberPopInCompositionHtml,
  buildOutroEndCardCompositionHtml,
  buildPatternInterruptCompositionHtml,
  buildSplitComparisonCompositionHtml,
  buildTemplateTokens,
  computeBoldTextCardLayoutBox,
  computeDataGraphicCompactCanvas,
  computeDataGraphicLayoutBox,
  computeIconCalloutLayoutBox,
  computeLowerThirdCompactCanvas,
  computeLowerThirdLayoutBox,
  computeNumberPopCompactCanvas,
  computeNumberPopLayoutBox,
  computeSplitComparisonLayoutBox,
  escapeHtml,
  getFramedOverlayWindow,
  stripChapterTimestampPrefix,
} from './mb_hyperframes_compositions';
import {
  canRunHyperframesWithinBudget,
  computeOverlayHoldPlan,
  createEmptyHyperframesStats,
  getHyperframesAvailability,
  recordHyperframesStat,
  resolvePreferredGraphicsEngine,
} from './mb_hyperframes_service';
import sharp from 'sharp';
import { planMidVideoPatternInterrupt } from '../../shared/motionProfiles';
import { checkOverlayCollisions } from '../engines/mb_auto_qa_gate';
import { renderMbLowerThirdPng } from './mb_visual_service';
import type { MotionIconKind } from '../../shared/scriptMotionGraphics';

function hexLum(hex: string): number {
  const m = hex.match(/^#([0-9a-f]{6})$/i);
  assert.ok(m, `Expected 6-digit hex color, got ${hex}`);
  const r = parseInt(m[1].slice(0, 2), 16) / 255;
  const g = parseInt(m[1].slice(2, 4), 16) / 255;
  const b = parseInt(m[1].slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function assertValidHfDoc(
  html: string,
  expectedCompId: string,
  expectedTransparent: boolean,
  w: number,
  h: number
) {
  assert.ok(html.includes('data-root="true"'), `${expectedCompId}: missing data-root`);
  assert.ok(
    html.includes(`data-composition-id="${expectedCompId}"`),
    `${expectedCompId}: missing data-composition-id`
  );
  assert.ok(html.includes(`data-width="${w}"`), `${expectedCompId}: wrong width`);
  assert.ok(html.includes(`data-height="${h}"`), `${expectedCompId}: wrong height`);
  assert.ok(html.includes('window.__timelines[compId] = tl'), `${expectedCompId}: missing timeline registration`);
  assert.ok(html.includes('./gsap.min.js'), `${expectedCompId}: missing local gsap bundle`);
  assert.ok(html.includes('./fonts/NotoSansDevanagari-Regular.ttf'), `${expectedCompId}: missing local Devanagari font`);
  assert.ok(!/https?:\/\/fonts\.googleapis|https?:\/\/cdn\./i.test(html), `${expectedCompId}: must remain 100% offline`);
  if (expectedTransparent) {
    assert.ok(html.includes('background: transparent !important'), `${expectedCompId}: alpha overlay must be transparent`);
  } else {
    assert.ok(!html.includes('background: transparent !important'), `${expectedCompId}: opaque MP4 must have solid background`);
  }
}

test('all 30 documentary templates resolve to high-contrast HyperFrames tokens', () => {
  assert.equal(DOC_RENDER_TEMPLATES.length, 30);
  for (const tpl of DOC_RENDER_TEMPLATES) {
    const tokens = buildTemplateTokens(tpl, null);
    assert.ok(hexLum(tokens.accent) >= 0.42, `${tpl.id}: accent too dark (${tokens.accent})`);
    assert.ok(hexLum(tokens.highlight) >= 0.48, `${tpl.id}: highlight too dark (${tokens.highlight})`);
    assert.equal(tokens.templateId, tpl.id);
  }
});

test('escapeHtml neutralizes HTML and script injection cleanly', () => {
  assert.equal(
    escapeHtml(`<script>alert("x")</script> & 'y'`),
    '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;'
  );
});

test('Tier 1 data graphic supports bar_compare, line_chart, timeline_callout, and semantic loss/profit coloring', () => {
  const tpl = DOC_RENDER_TEMPLATES[0];
  const barHtml = buildDataGraphicCompositionHtml({
    dataGraphic: {
      type: 'bar_compare',
      title: 'मुनाफ़ा बनाम लागत <test>',
      dataPoints: [
        { label: 'बिक्री राजस्व', value: 4500 },
        { label: 'लागत व टैक्स', value: 2800 },
        { label: 'शुद्ध मुनाफा', value: 1700 },
      ],
      unit: ' Cr',
      highlightNote: 'मार्जिन 37.8%',
    },
    template: tpl,
    brandTheme: DEFAULT_SIGNATURE_BRAND_THEME,
    position: 'top_right',
    durationSec: 4.5,
    width: 1920,
    height: 1080,
  });
  assertValidHfDoc(barHtml, 'data-graphic', true, 1920, 1080);
  assert.ok(!barHtml.includes('<test>'), 'HTML injection must be escaped');
  assert.ok(barHtml.includes(DEFAULT_SIGNATURE_BRAND_THEME.lossColor), 'cost/tax bar must use semantic loss color');
  assert.ok(barHtml.includes(DEFAULT_SIGNATURE_BRAND_THEME.profitColor), 'revenue bar must use semantic profit color');

  const lineHtml = buildDataGraphicCompositionHtml({
    dataGraphic: {
      type: 'line_chart',
      title: 'विकास दर',
      dataPoints: [
        { label: '2021', value: 100 },
        { label: '2022', value: 145 },
        { label: '2023', value: 210 },
      ],
      unit: '%',
    },
    template: tpl,
    position: 'top_left',
    durationSec: 4,
    width: 1280,
    height: 720,
  });
  assertValidHfDoc(lineHtml, 'data-graphic', true, 1280, 720);
  assert.ok(lineHtml.includes('dg-line') && lineHtml.includes('strokeDashoffset'));

  const tlHtml = buildDataGraphicCompositionHtml({
    dataGraphic: {
      type: 'timeline_callout',
      title: 'इतिहास',
      dataPoints: [
        { label: '1991', value: 1 },
        { label: '2008', value: 2 },
      ],
    },
    template: tpl,
    position: 'bottom_right',
    durationSec: 4,
    width: 1080,
    height: 1920,
  });
  assertValidHfDoc(tlHtml, 'data-graphic', true, 1080, 1920);
  assert.ok(tlHtml.includes('dg-tl-row'));
});

test('Tier 1 split comparison and breakdown backdrops generate valid compositions', () => {
  const tpl = DOC_RENDER_TEMPLATES[8]; // split_frame_analyst
  const cmpHtml = buildSplitComparisonCompositionHtml({
    card: {
      title: 'पुराना मॉडल बनाम नया मॉडल',
      left: { label: 'पारंपरिक दुकान', value: '₹12L', sentiment: 'loss' },
      right: { label: 'डिजिटल मॉडल', value: '₹45L', sentiment: 'profit' },
      footerNote: '3.75x वृद्धि',
      startSec: 1.5,
      durationSec: 4,
    },
    template: tpl,
    brandTheme: DEFAULT_SIGNATURE_BRAND_THEME,
    durationSec: 4,
    width: 1920,
    height: 1080,
  });
  assertValidHfDoc(cmpHtml, 'split-comparison', true, 1920, 1080);
  assert.ok(cmpHtml.includes('VS'));

  const ledgerHtml = buildBreakdownBackdropCompositionHtml({
    label: '₹100 का पूरा हिसाब',
    subLabel: 'लागत बनाम मुनाफ़ा',
    assetType: 'ledger_canvas',
    template: tpl,
    brandTheme: DEFAULT_SIGNATURE_BRAND_THEME,
    durationSec: 5,
    width: 1920,
    height: 1080,
  });
  assertValidHfDoc(ledgerHtml, 'breakdown-ledger_canvas', false, 1920, 1080);
});

test('Tier 2 kinetic caption track maps WordBoundary timings accurately', () => {
  const words = buildCaptionBeatWords({
    beatText: 'यह कंपनी करोड़ों कमाती है',
    beatStartSec: 0.5,
    beatEndSec: 3.0,
    boundaries: [
      { text: 'यह', offsetSec: 0.0, durationSec: 0.3 },
      { text: 'कंपनी', offsetSec: 0.35, durationSec: 0.45 },
      { text: 'करोड़ों', offsetSec: 0.85, durationSec: 0.55 },
      { text: 'कमाती', offsetSec: 1.45, durationSec: 0.5 },
      { text: 'है', offsetSec: 2.0, durationSec: 0.3 },
    ],
    sceneCapStartSec: 0.5,
  });
  assert.equal(words.length, 5);
  assert.equal(words[0].text, 'यह');
  assert.ok(words[2].startSec > words[1].startSec);

  const html = buildCaptionTrackCompositionHtml({
    beats: [
      {
        text: 'यह कंपनी करोड़ों कमाती है',
        startSec: 0.5,
        endSec: 3.0,
        words,
      },
    ],
    template: DOC_RENDER_TEMPLATES[2],
    brandTheme: DEFAULT_SIGNATURE_BRAND_THEME,
    highlightWords: ['करोड़ों'],
    suppressWindows: [{ startSec: 1.2, endSec: 1.6 }],
    durationSec: 4.0,
    width: 1280,
    height: 720,
  });
  assertValidHfDoc(html, 'caption-track', true, 1280, 720);
  assert.ok(html.includes('cap-w-key'));
  assert.ok(html.includes('suppress'));
});

test('Tier 3 brand & narrative compositions render valid contracts for all 6 icons', () => {
  const tpl = DOC_RENDER_TEMPLATES[1];
  assertValidHfDoc(
    buildChapterCardCompositionHtml({ chapterNum: 2, label: 'संकट की शुरुआत', yearTag: '1991', language: 'hi', template: tpl, durationSec: 1.6, width: 1280, height: 720 }),
    'chapter-card',
    true,
    1280,
    720
  );
  assertValidHfDoc(
    buildBoldTextBeatCompositionHtml({ headline: 'असली खेल कर्ज का था', subLabel: 'मुख्य बिंदु', highlightWords: ['कर्ज'], template: tpl, durationSec: 3.0, width: 1280, height: 720 }),
    'bold-text-beat',
    true,
    1280,
    720
  );
  const icons: MotionIconKind[] = ['rupee_stack', 'profit_up', 'loss_down', 'scale_compare', 'alert_shield', 'bank_vault'];
  for (const icon of icons) {
    assertValidHfDoc(
      buildIconCalloutCompositionHtml({ icon, headline: 'महत्वपूर्ण तथ्य', statLabel: '₹500 Cr', sentiment: 'neutral', template: tpl, durationSec: 2.5, width: 1280, height: 720 }),
      'icon-callout',
      true,
      1280,
      720
    );
  }
  assertValidHfDoc(
    buildNumberPopInCompositionHtml({
      event: {
        id: 'n1',
        rawText: '₹4,500 Cr',
        displayValue: '₹4,500 Cr',
        contextLabel: 'वार्षिक राजस्व',
        sentiment: 'profit',
        sentimentTag: 'REVENUE',
        triggerSec: 1.0,
        durationSec: 2.5,
        charIndex: 0,
        sfxKind: 'profit_chime',
      },
      position: 'top_right',
      template: tpl,
      durationSec: 2.5,
      width: 1280,
      height: 720,
    }),
    'number-pop-in',
    true,
    1280,
    720
  );
  assertValidHfDoc(
    buildLowerThirdCompositionHtml({ lowerThird: { title: 'आरबीआई रिपोर्ट', subtitle: 'वित्तीय वर्ष 2024', sourceTag: 'Source: RBI' }, template: tpl, durationSec: 3.5, width: 1280, height: 720 }),
    'lower-third',
    true,
    1280,
    720
  );
  assertValidHfDoc(
    buildPatternInterruptCompositionHtml({ headline: 'लेकिन असली सच्चाई कुछ और थी', tag: 'WAIT', template: tpl, durationSec: 1.4, width: 1280, height: 720 }),
    'pattern-interrupt',
    true,
    1280,
    720
  );
  assertValidHfDoc(
    buildOutroEndCardCompositionHtml({ ctaLine: 'सब्सक्राइब करें', disclaimer: 'केवल शैक्षिक उद्देश्य के लिए', template: tpl, durationSec: 6.5, width: 1280, height: 720 }),
    'outro-end-card',
    false,
    1280,
    720
  );
});

test('HyperFrames runtime service detects availability and tracks stats accurately', () => {
  const avail = getHyperframesAvailability();
  assert.equal(typeof avail.available, 'boolean');
  assert.equal(resolvePreferredGraphicsEngine('sharp'), 'sharp');
  assert.equal(
    resolvePreferredGraphicsEngine('hybrid_hyperframes'),
    avail.available ? 'hybrid_hyperframes' : 'sharp'
  );
  const stats = createEmptyHyperframesStats();
  recordHyperframesStat(stats, 'data_graphic', { ok: true, durationMs: 1200 });
  recordHyperframesStat(stats, 'data_graphic', { ok: false, durationMs: 400, fallbackReason: 'timeout' });
  assert.equal(stats.renderedClips, 1);
  assert.equal(stats.fallbackClips, 1);
  assert.equal(stats.totalMs, 1600);
  assert.deepEqual(stats.byKind.data_graphic, { ok: 1, fallback: 1, ms: 1600 });
});

test('holdAtEnd omits exit opacity tween and compact canvases cut 1080p pixel area safely', () => {
  const holdPlan = computeOverlayHoldPlan(6.5, 1.5, 0.24);
  assert.equal(holdPlan.animInSec, 1.5);
  assert.equal(holdPlan.holdSec, 5.0);
  assert.equal(holdPlan.fadeOutStartSec, 6.26);

  const shortPlan = computeOverlayHoldPlan(1.0, 2.0, 0.2);
  assert.equal(shortPlan.animInSec, 1.0);
  assert.equal(shortPlan.holdSec, 0);

  const dgBox = computeDataGraphicCompactCanvas(1920, 1080, 'top_right');
  assert.ok(dgBox.overlayX >= 0 && dgBox.overlayY >= 0);
  assert.ok(dgBox.overlayX + dgBox.canvasW <= 1920);
  assert.ok(dgBox.overlayY + dgBox.canvasH <= 1080);
  assert.ok(dgBox.canvasW * dgBox.canvasH < 1920 * 1080 * 0.35, 'compact dataGraphic canvas must drop >65% pixels');

  const npBox = computeNumberPopCompactCanvas(1920, 1080, 'top_left');
  assert.ok(npBox.overlayX >= 0 && npBox.overlayY >= 0);
  assert.ok(npBox.overlayX + npBox.canvasW <= 1920);
  assert.ok(npBox.overlayY + npBox.canvasH <= 1080);
  assert.ok(npBox.canvasW * npBox.canvasH < 1920 * 1080 * 0.12, 'compact numberPop canvas must drop >88% pixels');

  const ltBox = computeLowerThirdCompactCanvas(1080, 1920);
  assert.ok(ltBox.overlayX >= 0 && ltBox.overlayY >= 0);
  assert.ok(ltBox.overlayX + ltBox.canvasW <= 1080);
  assert.ok(ltBox.overlayY + ltBox.canvasH <= 1920);

  const dgHeld = buildDataGraphicCompositionHtml({
    dataGraphic: {
      type: 'bar_compare',
      title: 'मुनाफ़ा बनाम लागत',
      dataPoints: [
        { label: 'राजस्व', value: 120 },
        { label: 'लागत', value: 80 },
      ],
      unit: ' Cr',
    },
    template: DOC_RENDER_TEMPLATES[0],
    position: 'top_right',
    durationSec: holdPlan.animInSec,
    width: 1920,
    height: 1080,
    holdAtEnd: true,
    compactBox: dgBox,
  });
  assertValidHfDoc(dgHeld, 'data-graphic', true, dgBox.canvasW, dgBox.canvasH);
  assert.ok(!dgHeld.includes("opacity: 0, y: -10"), 'holdAtEnd must omit exit fade-out tween so tpad holds opaque frame');

  const outroHeld = buildOutroEndCardCompositionHtml({
    ctaLine: 'सब्सक्राइब करें',
    durationSec: 1.75,
    width: 1920,
    height: 1080,
    holdAtEnd: true,
  });
  assertValidHfDoc(outroHeld, 'outro-end-card', false, 1920, 1080);
  assert.ok(!outroHeld.includes("opacity: 0.08"), 'holdAtEnd outro must stay crisp until FFmpeg fade-out');
});

test('split_frame_right, split_frame_left, and polaroid_archive keep all HyperFrames overlays strictly inside framed window', () => {
  const resolutions: Array<[number, number]> = [
    [1280, 720],
    [1920, 1080],
  ];
  const modes = ['split_frame_right', 'split_frame_left', 'polaroid_archive'] as const;

  for (const [w, h] of resolutions) {
    for (const mode of modes) {
      const win = getFramedOverlayWindow(mode, w, h);
      assert.ok(win, `${mode} ${w}x${h}: framed window must exist`);

      const boxes = [
        { name: 'data_graphic', b: computeDataGraphicLayoutBox(w, h, mode === 'split_frame_left' ? 'top_left' : 'top_right', mode) },
        { name: 'number_pop', b: computeNumberPopLayoutBox(w, h, mode === 'split_frame_left' ? 'top_left' : 'top_right', mode) },
        { name: 'lower_third', b: computeLowerThirdLayoutBox(w, h, mode) },
        { name: 'bold_text_card', b: computeBoldTextCardLayoutBox(w, h, mode) },
        { name: 'icon_callout', b: computeIconCalloutLayoutBox(w, h, mode) },
        { name: 'split_comparison', b: computeSplitComparisonLayoutBox(w, h, mode) },
      ];

      for (const { name, b } of boxes) {
        assert.ok(b.x >= win.x + 6, `${mode} ${w}x${h} ${name}: left edge ${b.x} violates win.x ${win.x}`);
        assert.ok(b.y >= win.y + 6, `${mode} ${w}x${h} ${name}: top edge ${b.y} violates win.y ${win.y} (bleed regression!)`);
        assert.ok(b.x + b.w <= win.x + win.w - 6, `${mode} ${w}x${h} ${name}: right edge ${b.x + b.w} > ${win.x + win.w}`);
        assert.ok(b.y + b.h <= win.y + win.h - 6, `${mode} ${w}x${h} ${name}: bottom edge ${b.y + b.h} > ${win.y + win.h}`);
      }

      // Sidebar non-overlap assertion for split_frame_*
      if (mode === 'split_frame_right' || mode === 'split_frame_left') {
        const colW = Math.round(w * 0.312);
        const padX = Math.round(w * 0.042);
        const colX = mode === 'split_frame_left' ? w - padX - colW : padX;
        const sidebar = { x: colX, y: Math.round(h * 0.180), w: colW, h: Math.round(h * 0.585) };
        for (const { name, b } of boxes) {
          const overlaps =
            b.x < sidebar.x + sidebar.w &&
            b.x + b.w > sidebar.x &&
            b.y < sidebar.y + sidebar.h &&
            b.y + b.h > sidebar.y;
          assert.equal(overlaps, false, `${mode} ${w}x${h} ${name} must NEVER overlap sidebar`);
        }
      }

      // Verify compact canvases stay strictly inside full frame
      const dgCompact = computeDataGraphicCompactCanvas(w, h, mode === 'split_frame_left' ? 'top_left' : 'top_right', mode);
      const npCompact = computeNumberPopCompactCanvas(w, h, mode === 'split_frame_left' ? 'top_left' : 'top_right', mode);
      const ltCompact = computeLowerThirdCompactCanvas(w, h, mode);
      for (const [label, c] of [['dg', dgCompact], ['np', npCompact], ['lt', ltCompact]] as const) {
        assert.ok(c.overlayX >= 0 && c.overlayY >= 0, `${mode} ${w}x${h} ${label}: negative overlay origin`);
        assert.ok(c.overlayX + c.canvasW <= w && c.overlayY + c.canvasH <= h, `${mode} ${w}x${h} ${label}: overflows canvas`);
      }
    }
  }

  // Verify split_comparison is NOT swapped in rendered HTML
  const rightTpl = DOC_RENDER_TEMPLATES.find((t) => t.frameMode === 'split_frame_right');
  const leftTpl = DOC_RENDER_TEMPLATES.find((t) => t.frameMode === 'split_frame_left');
  assert.ok(rightTpl && leftTpl);
  const cmpRightHtml = buildSplitComparisonCompositionHtml({
    card: {
      title: 'तुलना',
      left: { label: 'पूंजी', value: '£440M', sentiment: 'neutral' },
      right: { label: 'घाटा', value: '£827M', sentiment: 'loss' },
      startSec: 1,
      durationSec: 3,
    },
    template: rightTpl,
    durationSec: 3,
    width: 1280,
    height: 720,
  });
  const cmpLeftHtml = buildSplitComparisonCompositionHtml({
    card: {
      title: 'तुलना',
      left: { label: 'पूंजी', value: '£440M', sentiment: 'neutral' },
      right: { label: 'घाटा', value: '£827M', sentiment: 'loss' },
      startSec: 1,
      durationSec: 3,
    },
    template: leftTpl,
    durationSec: 3,
    width: 1280,
    height: 720,
  });
  const rightLeftMatch = cmpRightHtml.match(/\.cmp-wrap\s*\{[^}]*left:\s*(\d+)px/);
  const leftLeftMatch = cmpLeftHtml.match(/\.cmp-wrap\s*\{[^}]*left:\s*(\d+)px/);
  assert.ok(rightLeftMatch && leftLeftMatch);
  assert.ok(Number(rightLeftMatch[1]) >= 508, `split_frame_right cmp left=${rightLeftMatch[1]} must be in right photo window`);
  assert.ok(Number(leftLeftMatch[1]) <= 120, `split_frame_left cmp left=${leftLeftMatch[1]} must be in left photo window`);
});

test('stripChapterTimestampPrefix removes MM:SS, HH:MM:SS, and chapter prefixes cleanly and chapter card uses opaque backdrop', () => {
  assert.equal(stripChapterTimestampPrefix('00:29 गुप्त खाता 88888 का जाल'), 'गुप्त खाता 88888 का जाल');
  assert.equal(stripChapterTimestampPrefix('01:04:12 - लीवरेज का खेल'), 'लीवरेज का खेल');
  assert.equal(stripChapterTimestampPrefix('अध्याय 03 • संकट'), 'संकट');
  assert.equal(stripChapterTimestampPrefix('CHAPTER 2: Collapse'), 'Collapse');

  const chHtml = buildChapterCardCompositionHtml({
    chapterNum: 3,
    label: '00:29 गुप्त खाता 88888 का जाल',
    yearTag: '1995',
    language: 'hi',
    template: DOC_RENDER_TEMPLATES[0],
    durationSec: 1.5,
    width: 1280,
    height: 720,
  });
  assert.ok(!chHtml.includes('00:29'), 'chapter card must NOT render raw MM:SS prefix');
  assert.ok(chHtml.includes('गुप्त खाता 88888 का जाल'));
  assert.ok(chHtml.includes('0.97') && chHtml.includes('0.98'), 'chapter card backdrop must be opaque enough to prevent bleed-through');
});

test('canRunHyperframesWithinBudget uses actual HF compute ms and reserves budget for outro', () => {
  // Even if wall-clock were 15 minutes, HF only used 105s < (360s - 45s) => allowed!
  assert.equal(
    canRunHyperframesWithinBudget({
      graphicsEngine: 'hybrid_hyperframes',
      aborted: false,
      hfElapsedMs: 105_723,
      budgetMs: 360_000,
      reserveMs: 45_000,
    }),
    true
  );
  // Scene overlays stop once remaining budget hits outro reserve (320s >= 315s)
  assert.equal(
    canRunHyperframesWithinBudget({
      graphicsEngine: 'hybrid_hyperframes',
      aborted: false,
      hfElapsedMs: 320_000,
      budgetMs: 360_000,
      reserveMs: 45_000,
    }),
    false
  );
  // Outro (reserveMs = 0) STILL executes at 320s < 360s!
  assert.equal(
    canRunHyperframesWithinBudget({
      graphicsEngine: 'hybrid_hyperframes',
      aborted: false,
      hfElapsedMs: 320_000,
      budgetMs: 360_000,
      reserveMs: 0,
    }),
    true
  );
  // Hard exhausted or aborted => blocked
  assert.equal(
    canRunHyperframesWithinBudget({
      graphicsEngine: 'hybrid_hyperframes',
      aborted: false,
      hfElapsedMs: 361_000,
      budgetMs: 360_000,
      reserveMs: 0,
    }),
    false
  );
  assert.equal(
    canRunHyperframesWithinBudget({
      graphicsEngine: 'hybrid_hyperframes',
      aborted: true,
      hfElapsedMs: 0,
      budgetMs: 360_000,
      reserveMs: 0,
    }),
    false
  );
});

test('planMidVideoPatternInterrupt avoids chapter card windows cleanly', () => {
  const scenes = [
    { sceneIndex: 0, startGlobalSec: 0, durationSec: 15, caption: 'हुक' },
    { sceneIndex: 1, startGlobalSec: 15, durationSec: 15, caption: 'दोहरी चाबी' },
    { sceneIndex: 2, startGlobalSec: 30, durationSec: 16, caption: 'गुप्त खाता' },
    { sceneIndex: 3, startGlobalSec: 46, durationSec: 18, caption: 'कोबे भूकंप के बाद 827 मिलियन घाटा' },
    { sceneIndex: 4, startGlobalSec: 64, durationSec: 17, caption: 'पूंजी से दोगुना घाटा' },
    { sceneIndex: 5, startGlobalSec: 81, durationSec: 17, caption: 'सबक' },
  ];
  const avoid = scenes
    .filter((s) => s.sceneIndex > 0)
    .map((s) => ({ startSec: s.startGlobalSec, endSec: s.startGlobalSec + 1.7 }));

  const pi = planMidVideoPatternInterrupt({ scenes, totalDurationSec: 98, avoidWindows: avoid });
  assert.ok(pi, 'pattern interrupt should still be scheduled');
  const resolvedPi = pi!;
  for (const w of avoid) {
    const overlaps: boolean = resolvedPi.startGlobalSec < w.endSec && resolvedPi.endGlobalSec > w.startSec;
    assert.equal(overlaps, false, `PI [${resolvedPi.startGlobalSec},${resolvedPi.endGlobalSec}] collided with chapter [${w.startSec},${w.endSec}]`);
  }
});

test('checkOverlayCollisions catches intentional real collisions while ignoring takeover vs static sidebar chrome', () => {
  // Intentional sidebar overlap MUST be caught
  const sidebarHit = checkOverlayCollisions([
    { id: 's0_split_col', kind: 'sidebar_chrome', startSec: 0, endSec: 15, x: 54, y: 130, w: 399, h: 421 },
    { id: 's0_lcard_0', kind: 'bold_text_card', startSec: 5, endSec: 8, x: 220, y: 240, w: 840, h: 200 },
  ]);
  assert.equal(sidebarHit.length, 1);

  // Intentional pattern_interrupt vs chapter_card MUST be caught
  const piChapterHit = checkOverlayCollisions([
    { id: 's3_chapter_card', kind: 'chapter_card', startSec: 46, endSec: 47.55, x: 0, y: 0, w: 1280, h: 720 },
    { id: 's3_pattern_interrupt', kind: 'pattern_interrupt', startSec: 46.3, endSec: 47.7, x: 0, y: 245, w: 1280, h: 230 },
  ]);
  assert.equal(piChapterHit.length, 1);

  // Intentional full-frame chapter takeover vs static sidebar_chrome MUST NOT false-positive
  const expectedTakeover = checkOverlayCollisions([
    { id: 's3_split_col', kind: 'sidebar_chrome', startSec: 46, endSec: 64, x: 54, y: 130, w: 399, h: 421 },
    { id: 's3_chapter_card', kind: 'chapter_card', startSec: 46, endSec: 47.55, x: 0, y: 0, w: 1280, h: 720 },
  ]);
  assert.equal(expectedTakeover.length, 0);

  // Intentional lower_third vs sidebar_chrome MUST be caught
  const ltSidebarHit = checkOverlayCollisions([
    { id: 's5_split_col', kind: 'sidebar_chrome', startSec: 81, endSec: 98, x: 54, y: 130, w: 399, h: 421 },
    { id: 's5_lt', kind: 'lower_third', startSec: 83, endSec: 88, x: 58, y: 460, w: 420, h: 90 },
  ]);
  assert.equal(ltSidebarHit.length, 1);
});

test('renderMbLowerThirdPng Sharp fallback respects split_frame_right and split_frame_left pixel boundaries', async () => {
  for (const mode of ['split_frame_right', 'split_frame_left'] as const) {
    const tpl = DOC_RENDER_TEMPLATES.find((t) => t.frameMode === mode);
    assert.ok(tpl, `Expected template with frameMode=${mode}`);
    const win = getFramedOverlayWindow(mode, 1280, 720)!;
    const buf = await renderMbLowerThirdPng({
      lowerThird: {
        title: 'गुप्त एरर अकाउंट 88888',
        subtitle: 'कागज़ों में मुनाफा, अंदर करोड़ों का घाटा',
        startSec: 1.7,
        durationSec: 5.5,
      },
      themeId: 'wallstreet_obsidian',
      template: tpl,
      width: 1280,
      height: 720,
    });
    const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
    let minX = info.width;
    let maxX = -1;
    let minY = info.height;
    let maxY = -1;
    for (let y = 0; y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        const a = data[(y * info.width + x) * info.channels + 3];
        if (a > 10) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    assert.ok(maxX > minX && maxY > minY, 'Sharp lower-third PNG must draw visible pixels');
    assert.ok(minX >= win.x, `${mode}: Sharp lower-third minX=${minX} bled left of win.x=${win.x}`);
    assert.ok(maxX <= win.x + win.w, `${mode}: Sharp lower-third maxX=${maxX} bled right of ${win.x + win.w}`);
    assert.ok(minY >= win.y, `${mode}: Sharp lower-third minY=${minY} bled above win.y=${win.y}`);
    assert.ok(maxY <= win.y + win.h, `${mode}: Sharp lower-third maxY=${maxY} bled below ${win.y + win.h}`);
  }
});

