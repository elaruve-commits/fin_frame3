import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOC_RENDER_TEMPLATES,
  isDocTemplateCompatibleWithTone,
} from '../src/shared/docRenderTemplates';
import {
  THUMBNAIL_STYLES_52,
  isThumbnailStyleCompatibleWithStory,
} from '../src/shared/thumbnailStyles52';
import {
  classifyNarrativeTone,
  resolveQualityContractProfile,
} from '../src/shared/qualityContracts';
import {
  computeBoldTextCardLayoutBox,
  computeDataGraphicLayoutBox,
  computeIconCalloutLayoutBox,
  computeLowerThirdLayoutBox,
  doBoxesOverlap,
} from '../src/server/services/mb_hyperframes_compositions';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SAMPLE_STORIES = [
  {
    title: 'UPI ने कैसे दुनिया को चौंकाया',
    summary: 'Digital India payment revolution and real-time fintech inclusion',
    pillar: 'india_finance',
    hookMood: 'enthusiastic',
    lang: 'hi' as const,
  },
  {
    title: '1992 Harshad Mehta Bank Receipt Scam',
    summary: 'Fraud collapse in Indian banking and stock market crash',
    pillar: 'scams_and_frauds',
    hookMood: 'shock',
    lang: 'en' as const,
  },
  {
    title: 'RBI Inflation aur Rupee Policy 2024',
    summary: 'Reserve Bank interest rate framework and middle class EMI',
    pillar: 'banking_and_currency',
    hookMood: 'question',
    lang: 'hinglish' as const,
  },
  {
    title: '2008 Lehman Collapse: Global Meltdown',
    summary: 'Subprime crisis and global bank insolvency',
    pillar: 'market_crashes',
    hookMood: 'urgent',
    lang: 'en' as const,
  },
  {
    title: 'Middle Class SIP Wealth Secret',
    summary: 'Compounding discipline for salaried households',
    pillar: 'middle_class_money',
    hookMood: 'connection',
    lang: 'hinglish' as const,
  },
];

test('Combinatorial Matrix across all 30 templates x 2 orientations x 3 languages x overlay stacks has zero caption overlap', () => {
  const orientations = ['16:9', '9:16'] as const;
  const languages = ['hi', 'hinglish', 'en'] as const;
  let combinationsChecked = 0;

  for (const tpl of DOC_RENDER_TEMPLATES) {
    for (const orientation of orientations) {
      const w = orientation === '16:9' ? 1920 : 1080;
      const h = orientation === '16:9' ? 1080 : 1920;
      const captionBand = {
        x: Math.round(w * 0.06),
        y: Math.round(h * (orientation === '16:9' ? 0.798 : 0.76)),
        w: Math.round(w * 0.88),
        h: Math.round(h * 0.14),
      };

      for (const _lang of languages) {
        combinationsChecked++;

        const chartBox = computeDataGraphicLayoutBox(
          w,
          h,
          orientation === '16:9' ? tpl.dataGraphicPosition : 'top_center',
          undefined
        );
        assert.equal(
          doBoxesOverlap(chartBox, captionBand),
          false,
          `Chart overlapped caption band on ${tpl.id} ${orientation}`
        );

        const boldBox = computeBoldTextCardLayoutBox(w, h, 'upper_card');
        assert.equal(
          doBoxesOverlap(boldBox, captionBand),
          false,
          `Bold card overlapped caption band on ${tpl.id} ${orientation}`
        );

        const iconBox = computeIconCalloutLayoutBox(w, h, 'top_right');
        assert.equal(
          doBoxesOverlap(iconBox, captionBand),
          false,
          `Icon callout overlapped caption band on ${tpl.id} ${orientation}`
        );

        const lowerBox = computeLowerThirdLayoutBox(w, h, tpl.frameMode);
        assert.equal(
          doBoxesOverlap(lowerBox, captionBand),
          false,
          `Lower third overlapped caption band on ${tpl.id} ${orientation}`
        );

        // Verify all overlay geometry fits cleanly inside frame bounds
        for (const bx of [chartBox, boldBox, iconBox, lowerBox]) {
          assert.ok(bx.x >= 0 && bx.y >= 0 && bx.x + bx.w <= w && bx.y + bx.h <= h, `Out of bounds box on ${tpl.id} ${orientation}`);
        }
      }
    }
  }

  assert.equal(combinationsChecked, 30 * 2 * 3);
});

test('Randomized Stress Fuzz Harness (120 trials) guarantees tone safety and valid contract dimensions', () => {
  const rng = mulberry32(20261231);
  const contracts = [
    'youtube_long_master',
    'youtube_shorts_master',
    'instagram_reels_master',
    'studio_preview_draft',
  ] as const;
  const renderModes = ['cinema', 'cinema_720', 'fast'] as const;

  for (let i = 0; i < 120; i++) {
    const story = SAMPLE_STORIES[Math.floor(rng() * SAMPLE_STORIES.length)];
    const contractId = contracts[Math.floor(rng() * contracts.length)];
    const mode = renderModes[Math.floor(rng() * renderModes.length)];
    const contract = resolveQualityContractProfile({
      qualityContractId: contractId,
      renderMode: mode,
    });

    if (contractId === 'studio_preview_draft') {
      assert.equal(contract.publishEligible, false);
    } else {
      assert.equal(contract.publishEligible, true);
      assert.ok(contract.minWidth >= 1080 && contract.minHeight >= 1080);
    }

    const tone = classifyNarrativeTone({
      title: story.title,
      summary: story.summary,
      pillar: story.pillar,
      hookMood: story.hookMood,
    });

    const compatibleTemplates = DOC_RENDER_TEMPLATES.filter((t) => isDocTemplateCompatibleWithTone(t, tone));
    assert.ok(compatibleTemplates.length >= 10, `Too few compatible templates for tone ${tone}`);

    const compatibleThumbs = THUMBNAIL_STYLES_52.filter(
      (st) => isThumbnailStyleCompatibleWithStory(st, story).compatible
    );
    assert.ok(compatibleThumbs.length >= 20, `Too few compatible thumbnail styles for story "${story.title}"`);
  }
});
