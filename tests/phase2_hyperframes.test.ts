import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import {
  buildBreakdownBackdropCompositionHtml,
  buildCaptionTrackCompositionHtml,
  buildNumberPopInCompositionHtml,
  buildOutroEndCardCompositionHtml,
  formatNumberPopInterpolatedValue,
  getFramedOverlayWindow,
  parseNumberPopCountUpSpec,
} from '../src/server/services/mb_hyperframes_compositions';
import {
  renderMbBreakdownBackdropPng,
  type MBOutroVariantId,
} from '../src/server/services/mb_visual_service';
import {
  DOC_RENDER_TEMPLATES,
  type DocRenderTemplate,
} from '../src/shared/docRenderTemplates';
import { THUMBNAIL_STYLES_52 } from '../src/shared/thumbnailStyles52';

function findTemplateByFrameMode(frameMode: string): DocRenderTemplate {
  const match = DOC_RENDER_TEMPLATES.find((t) => t.frameMode === frameMode);
  assert.ok(match, `Expected a video template with frameMode="${frameMode}"`);
  return match;
}

describe('Phase 2 HyperFrames completion tests', () => {
  describe('1. All five Outro Variants', () => {
    const variants: MBOutroVariantId[] = [
      'classic_vault',
      'split_accent_band',
      'editorial_framed_card',
      'minimal_cinematic',
      'spotlight_emblem',
    ];

    it('renders five genuinely distinct HTML/CSS/GSAP compositions in landscape and portrait', () => {
      const template = DOC_RENDER_TEMPLATES[0];
      const landscapeOutputs = new Map<MBOutroVariantId, string>();
      const portraitOutputs = new Map<MBOutroVariantId, string>();

      for (const variant of variants) {
        const htmlL = buildOutroEndCardCompositionHtml({
          ctaLine: 'अगले विश्लेषण के लिए सब्सक्राइब करें',
          disclaimer: 'शैक्षिक उद्देश्य के लिए।',
          brandWordmark: 'Finance ki files',
          brandHandle: '@financekifiles',
          variant,
          template,
          durationSec: 4.5,
          width: 1920,
          height: 1080,
          holdAtEnd: false,
        });
        const htmlP = buildOutroEndCardCompositionHtml({
          ctaLine: 'Subscribe for the next deep dive',
          disclaimer: 'For educational purposes only.',
          brandWordmark: 'Finance ki files',
          brandHandle: '@financekifiles',
          variant,
          template,
          durationSec: 4.5,
          width: 1080,
          height: 1920,
          holdAtEnd: true,
        });

        assert.ok(
          htmlL.includes(`data-outro-variant="${variant}"`),
          `${variant} landscape missing data-outro-variant`
        );
        assert.ok(
          htmlL.includes(`out-variant-${variant}`),
          `${variant} landscape missing .out-variant-${variant}`
        );
        assert.ok(
          htmlL.includes('NEXT EPISODE') && htmlL.includes('PLAYLIST'),
          `${variant} missing end-screen slots`
        );
        assert.ok(
          htmlL.includes('Finance ki files') && htmlL.includes('@financekifiles'),
          `${variant} missing branding`
        );
        assert.ok(
          htmlL.includes('data-duration="4.500"') || htmlL.includes('data-duration="4.5"'),
          `${variant} missing duration metadata`
        );
        assert.ok(
          !htmlP.includes('opacity: 0.08'),
          `${variant} with holdAtEnd=true must not fade background to opacity: 0.08`
        );

        landscapeOutputs.set(variant, htmlL);
        portraitOutputs.set(variant, htmlP);
      }

      // Verify every pair is genuinely distinct (not aliases).
      for (let i = 0; i < variants.length; i++) {
        for (let j = i + 1; j < variants.length; j++) {
          const a = variants[i];
          const b = variants[j];
          assert.notEqual(
            landscapeOutputs.get(a),
            landscapeOutputs.get(b),
            `Variants ${a} and ${b} must differ in landscape`
          );
          assert.notEqual(
            portraitOutputs.get(a),
            portraitOutputs.get(b),
            `Variants ${a} and ${b} must differ in portrait`
          );
          // Strip the variant identifier token itself to prove structural/layout differences exist.
          const normA = landscapeOutputs.get(a)!.replaceAll(a, 'VARIANT');
          const normB = landscapeOutputs.get(b)!.replaceAll(b, 'VARIANT');
          assert.notEqual(
            normA,
            normB,
            `Variants ${a} and ${b} must have distinct markup/CSS/GSAP beyond variant name`
          );
        }
      }

      // Spot-check asymmetric layout distinction for split_accent_band in landscape
      assert.match(
        landscapeOutputs.get('split_accent_band')!,
        /left|column|grid|flex-direction|accent-band|side/i
      );
    });
  });

  describe('2. Breakdown Backdrop integration & geometry parity', () => {
    it('builds valid geometry-aligned breakdown backdrop HTML with KPI pills and holdAtEnd', () => {
      const template = DOC_RENDER_TEMPLATES[0];
      const htmlLand = buildBreakdownBackdropCompositionHtml({
        label: 'Q4 Revenue ₹4,500 Cr vs Last Year',
        subLabel: 'EBITDA margin rose 18.3% across 1,25,000 stores',
        assetType: 'ledger_canvas',
        template,
        durationSec: 1.35,
        width: 1920,
        height: 1080,
        holdAtEnd: true,
      });
      assert.ok(htmlLand.includes('MATH LEDGER'));
      assert.ok(htmlLand.includes('data-bd-type="ledger_canvas"'));
      assert.ok(htmlLand.includes('data-bd-compact="0"'));
      assert.ok(htmlLand.includes('72%'), 'landscape breakdown frame should match Sharp 72% width');
      assert.ok(htmlLand.includes('₹4,500 Cr') || htmlLand.includes('18.3%'), 'should extract KPI pills');

      const htmlCompact = buildBreakdownBackdropCompositionHtml({
        label: 'Unit Economics',
        subLabel: 'Margin $2.75B',
        assetType: 'data_card',
        template,
        durationSec: 1.35,
        width: 720,
        height: 405,
        holdAtEnd: true,
      });
      assert.ok(htmlCompact.includes('DATA BRIEF'));
      assert.ok(htmlCompact.includes('data-bd-type="data_card"'));
      assert.ok(htmlCompact.includes('data-bd-compact="1"'));
      assert.ok(htmlCompact.includes('80%'), 'compact split landscape frame should use 80% width');

      const htmlPortrait = buildBreakdownBackdropCompositionHtml({
        label: 'Debt Ratio',
        assetType: 'ledger_canvas',
        template,
        durationSec: 1.35,
        width: 1080,
        height: 1920,
        holdAtEnd: true,
      });
      assert.ok(htmlPortrait.includes('88%'), 'portrait breakdown frame should use 88% width');
    });

    it('wires buildBreakdownBackdropCompositionHtml into mb_video_renderer.ts with Sharp fallback intact', () => {
      const rendererSrc = fs.readFileSync(
        path.resolve('src/server/engines/mb_video_renderer.ts'),
        'utf8'
      );
      assert.ok(rendererSrc.includes('buildBreakdownBackdropCompositionHtml'));
      assert.ok(
        rendererSrc.includes("recordHyperframesStat(hfStats, 'breakdown_backdrop', hfBdRes)"),
        'renderer must record breakdown_backdrop HyperFrames stats'
      );
      assert.ok(
        rendererSrc.includes('renderMbBreakdownBackdropPng'),
        'Sharp breakdown backdrop fallback must stay intact'
      );
      assert.ok(
        rendererSrc.includes('pushVideoInput(hfBdMp4)'),
        'hfBdMp4 must be attached via pushVideoInput without -framerate'
      );
      assert.ok(
        rendererSrc.includes('buildHfBdFilter('),
        'hfBdIdx must use tpad/scale/fps/trim hold filter instead of Ken Burns'
      );
      assert.ok(
        rendererSrc.includes('computeOverlayHoldPlan(npDur, 0.95, 0.18)'),
        'NumberPop hold plan should allocate 0.95s animInSec so count-up completes visibly'
      );
    });

    it('retains working Sharp renderMbBreakdownBackdropPng fallback', async () => {
      const png = await renderMbBreakdownBackdropPng({
        width: 640,
        height: 360,
        label: 'FALLBACK CHECK ₹120 Cr',
      });
      assert.ok(Buffer.isBuffer(png) && png.length > 1000, 'Sharp fallback must return valid PNG buffer');
      assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    });
  });

  describe('3. Real NumberPop Count-Up animation', () => {
    it('parses and formats integers, decimals, percentages, currencies, signs, grouping, and Devanagari digits', () => {
      const cases = [
        { input: '1,250', target: 1250, decimals: 0, grouping: 'western' },
        { input: '40', target: 40, decimals: 0, grouping: 'none' },
        { input: '18.3%', target: 18.3, decimals: 1, grouping: 'none' },
        { input: '₹4,500 Cr', target: 4500, decimals: 0, grouping: 'western' },
        { input: '$2.75B', target: 2.75, decimals: 2, grouping: 'none' },
        { input: '€5.44 अरब', target: 5.44, decimals: 2, grouping: 'none' },
        { input: '£120', target: 120, decimals: 0, grouping: 'none' },
        { input: 'Rs. 500', target: 500, decimals: 0, grouping: 'none' },
        { input: 'INR 1,200', target: 1200, decimals: 0, grouping: 'western' },
        { input: 'USD 89.5', target: 89.5, decimals: 1, grouping: 'none' },
        { input: '₹1,25,000', target: 125000, decimals: 0, grouping: 'indian' },
        { input: '-42.5%', target: -42.5, decimals: 1, grouping: 'none' },
        { input: '−₹500 Cr', target: -500, decimals: 0, grouping: 'none' },
        { input: '+12%', target: 12, decimals: 0, grouping: 'none' },
        { input: '₹४,५०० करोड़', target: 4500, decimals: 0, grouping: 'western', devanagari: true },
      ];

      for (const c of cases) {
        const spec = parseNumberPopCountUpSpec(c.input);
        assert.equal(spec.animatable, true, `expected animatable=true for "${c.input}"`);
        assert.equal(spec.targetValue, c.target, `target mismatch for "${c.input}"`);
        assert.equal(spec.decimals, c.decimals, `decimals mismatch for "${c.input}"`);
        assert.equal(spec.groupingStyle, c.grouping, `grouping mismatch for "${c.input}"`);
        if (c.devanagari) {
          assert.equal(spec.hasDevanagariDigits, true);
        }

        const mid = formatNumberPopInterpolatedValue(c.target * 0.5, spec);
        const start = formatNumberPopInterpolatedValue(0, spec);
        const end = formatNumberPopInterpolatedValue(c.target, spec);
        assert.notEqual(mid, start, `mid value should move away from start for "${c.input}"`);
        assert.notEqual(mid, c.input, `mid value should differ from final for "${c.input}"`);
        assert.equal(end, c.input, `final interpolated value must exactly equal "${c.input}"`);
      }

      // Non-animatable inputs
      assert.equal(parseNumberPopCountUpSpec('0').animatable, false);
      assert.equal(parseNumberPopCountUpSpec('0.0%').animatable, false);
      assert.equal(parseNumberPopCountUpSpec('2020-2025').animatable, false);
      assert.equal(parseNumberPopCountUpSpec('10 to 20').animatable, false);
      assert.equal(parseNumberPopCountUpSpec('').animatable, false);
    });

    it('emits a genuine GSAP count-up tween starting at 0 and locking exactFinal with tabular-nums', () => {
      const template = DOC_RENDER_TEMPLATES[0];
      const html = buildNumberPopInCompositionHtml({
        event: {
          id: 'np_test_1',
          rawText: '₹1,25,000 Cr',
          displayValue: '₹1,25,000 Cr',
          contextLabel: 'Total Market Cap',
          sentiment: 'profit',
          sentimentTag: 'GROWTH',
          triggerSec: 0,
          durationSec: 2.5,
          charIndex: 0,
          sfxKind: 'profit_chime',
        },
        position: 'top_right',
        template,
        durationSec: 0.95,
        width: 1920,
        height: 1080,
        holdAtEnd: true,
      });

      assert.ok(html.includes('tabular-nums'), 'must use tabular-nums to prevent layout jitter');
      assert.ok(html.includes('white-space: nowrap'), 'must avoid line wrapping during count-up');
      assert.match(html, /tl\.fromTo\(\s*npState\s*,/, 'must drive real GSAP count-up tween');
      assert.ok(html.includes('onUpdate'), 'must update DOM text on every tween tick');
      assert.ok(html.includes('onComplete'), 'must lock exact final text on completion');
      assert.ok(html.includes('₹1,25,000 Cr'), 'must preserve exactFinal literal');

      // Execute the embedded formatNpValue function directly from the generated HTML
      const fnMatch = html.match(/function formatNpValue\(raw\) \{[\s\S]*?\n    \}/);
      const specMatch = html.match(/var npSpec = (\{[\s\S]*?\});/);
      const devMatch = html.match(/var npDevDigits = (\[[\s\S]*?\]);/);
      assert.ok(fnMatch && specMatch && devMatch, 'expected npSpec, npDevDigits, and formatNpValue in script');
      const sandbox: Record<string, unknown> = {};
      vm.runInNewContext(
        `${specMatch![0]}\n${devMatch![0]}\n${fnMatch![0]}\nresultStart = formatNpValue(npSpec.startValue);\nresultMid = formatNpValue(npSpec.targetValue * 0.5);\nresultEnd = formatNpValue(npSpec.targetValue);`,
        sandbox
      );
      assert.equal(sandbox.resultStart, '₹0 Cr');
      assert.notEqual(sandbox.resultMid, sandbox.resultStart);
      assert.notEqual(sandbox.resultMid, '₹1,25,000 Cr');
      assert.equal(sandbox.resultEnd, '₹1,25,000 Cr');
    });
  });

  describe('4. Caption track alignment & key-word highlight restoration', () => {
    const sampleBeats = [
      {
        startSec: 0.2,
        endSec: 2.2,
        text: 'India grew ₹4,500 Cr fast',
        words: [
          { text: 'India', startSec: 0.2, endSec: 0.6 },
          { text: 'grew', startSec: 0.6, endSec: 1.0 },
          { text: '₹4,500', startSec: 1.0, endSec: 1.4, isHighlighted: true },
          { text: 'Cr', startSec: 1.4, endSec: 1.8 },
          { text: 'fast', startSec: 1.8, endSec: 2.2 },
        ],
      },
    ];

    it('restores .cap-w-key highlight color and shadow after word deactivation', () => {
      const template = DOC_RENDER_TEMPLATES[0];
      const html = buildCaptionTrackCompositionHtml({
        beats: sampleBeats,
        template,
        highlightWords: ['India'],
        suppressWindows: [{ startSec: 1.0, endSec: 0.5 }], // reversed/empty window should be safely ignored
        durationSec: 3.0,
        width: 1920,
        height: 1080,
      });

      assert.ok(html.includes('.cap-w.cap-w-key'), 'must style .cap-w.cap-w-key explicitly');
      assert.ok(html.includes('"isKey":true'), 'script schedule must mark key/number words with isKey:true');
      assert.ok(html.includes('"isKey":false'), 'script schedule must mark regular words with isKey:false');
      assert.ok(html.includes('restColor = w.isKey ? keyColor'), 'must restore keyColor instead of hardcoding #FFFFFF');
      assert.ok(html.includes('restShadow'), 'must restore textShadow on deactivation');
      assert.ok(html.includes('sw.endSec <= sw.startSec'), 'must guard empty/reversed suppressWindows');
    });

    it('aligns split_frame_left and split_frame_right strictly under framed photo window and clears letterbox_239 bar', () => {
      const splitLeftTpl = findTemplateByFrameMode('split_frame_left');
      const splitRightTpl = findTemplateByFrameMode('split_frame_right');
      const letterboxTpl = findTemplateByFrameMode('letterbox_239');
      const fullBleedTpl = findTemplateByFrameMode('full_bleed');
      const w = 1920;
      const h = 1080;

      const leftWin = getFramedOverlayWindow('split_frame_left', w, h);
      assert.ok(leftWin, 'split_frame_left must return a framed window');
      const htmlLeft = buildCaptionTrackCompositionHtml({
        beats: sampleBeats,
        template: splitLeftTpl,
        durationSec: 3.0,
        width: w,
        height: h,
      });
      const leftMatch = htmlLeft.match(/data-band-left="(\d+)"[^>]*data-band-width="(\d+)"/);
      assert.ok(leftMatch, 'split_frame_left must expose data-band-left and data-band-width');
      assert.equal(Number(leftMatch![1]), leftWin.x, 'split_frame_left band left must equal photo window x');
      assert.equal(Number(leftMatch![2]), leftWin.w, 'split_frame_left band width must equal photo window w');

      const rightWin = getFramedOverlayWindow('split_frame_right', w, h);
      assert.ok(rightWin, 'split_frame_right must return a framed window');
      const htmlRight = buildCaptionTrackCompositionHtml({
        beats: sampleBeats,
        template: splitRightTpl,
        durationSec: 3.0,
        width: w,
        height: h,
      });
      const rightMatch = htmlRight.match(/data-band-left="(\d+)"[^>]*data-band-width="(\d+)"/);
      assert.ok(rightMatch, 'split_frame_right must expose data-band-left and data-band-width');
      assert.equal(Number(rightMatch![1]), rightWin.x, 'split_frame_right band left must equal photo window x');
      assert.equal(Number(rightMatch![2]), rightWin.w, 'split_frame_right band width must equal photo window w');

      const htmlLb = buildCaptionTrackCompositionHtml({
        beats: sampleBeats,
        template: letterboxTpl,
        durationSec: 3.0,
        width: w,
        height: h,
      });
      const lbBottom = Number(htmlLb.match(/data-band-bottom="(\d+)"/)?.[1] || 0);
      assert.ok(
        lbBottom >= Math.round(h * 0.105),
        `letterbox_239 bandBottom (${lbBottom}px) must sit clearly above the bottom letterbox bar`
      );

      const htmlFull = buildCaptionTrackCompositionHtml({
        beats: sampleBeats,
        template: fullBleedTpl,
        durationSec: 3.0,
        width: w,
        height: h,
      });
      const fullLeft = Number(htmlFull.match(/data-band-left="(\d+)"/)?.[1] || 0);
      const fullWidth = Number(htmlFull.match(/data-band-width="(\d+)"/)?.[1] || 0);
      assert.equal(fullLeft, Math.round((w - fullWidth) / 2), 'full_bleed captions must be horizontally centered');
    });
  });

  describe('5. Preset preservation', () => {
    it('preserves all 30 video templates and 52 thumbnail archetypes', () => {
      assert.equal(DOC_RENDER_TEMPLATES.length, 30);
      assert.equal(THUMBNAIL_STYLES_52.length, 52);
    });
  });
});
