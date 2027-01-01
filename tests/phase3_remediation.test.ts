import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import sharp from 'sharp';
import { DOC_RENDER_TEMPLATES } from '../src/shared/docRenderTemplates';
import { THUMBNAIL_STYLES_52 } from '../src/shared/thumbnailStyles52';
import type { SignatureBrandThemeConfig } from '../src/shared/brandThemeConfig';
import {
  buildBoldTextBeatCompositionHtml,
  buildBreakdownBackdropCompositionHtml,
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
  computeCompositionScale,
  pickContrastingForeground,
  scalePx,
} from '../src/server/services/mb_hyperframes_compositions';
import {
  allocatePerActHyperframesBudgets,
  canRunActHyperframesWithinBudget,
  canRunHyperframesWithinBudget,
  createEmptyHyperframesStats,
  detectEffectiveMemoryMb,
  getHyperframesAvailability,
  normalizeHyperframesActId,
  recordActHyperframesUsage,
  recordHyperframesStat,
  renderHyperframesClip,
  resolveHyperframesRenderQuality,
  snapshotActBudgetsForStats,
} from '../src/server/services/mb_hyperframes_service';

const BASE_FONTS = {
  fontDevanagari: 'Noto Sans Devanagari',
  fontEnglish: 'Noto Sans Display, Liberation Sans',
  fontPairSvg: 'Noto Sans Devanagari, Noto Sans Display, Liberation Sans, sans-serif',
  fontMonoSvg: 'JetBrains Mono, DejaVu Sans Mono, monospace',
};

const THEMES: Record<'emerald' | 'crimson' | 'cyan' | 'neutral', SignatureBrandThemeConfig> = {
  emerald: {
    id: 'charcoal_emerald_gold',
    name: 'Emerald & Gold',
    primaryBg: '#0B1612',
    primarySurface: '#10211B',
    primaryBorderRgba: 'rgba(245, 197, 66, 0.56)',
    primaryAccent: '#F5C542',
    accentSoft: '#FDE68A',
    profitColor: '#22C55E',
    profitBg: '#052E16',
    lossColor: '#EF4444',
    lossBg: '#450A0A',
    neutralText: '#FFFDF7',
    mutedText: '#CBD5E1',
    ...BASE_FONTS,
  },
  crimson: {
    id: 'obsidian_bullion_gold',
    name: 'Crimson Dossier',
    primaryBg: '#1A0B0E',
    primarySurface: '#2A1016',
    primaryBorderRgba: 'rgba(239, 68, 68, 0.58)',
    primaryAccent: '#DC2626',
    accentSoft: '#FCA5A5',
    profitColor: '#22C55E',
    profitBg: '#052E16',
    lossColor: '#EF4444',
    lossBg: '#450A0A',
    neutralText: '#FFF7F7',
    mutedText: '#E2CBD0',
    ...BASE_FONTS,
  },
  cyan: {
    id: 'obsidian_bullion_gold',
    name: 'Cyan Vault',
    primaryBg: '#07151B',
    primarySurface: '#0B232D',
    primaryBorderRgba: 'rgba(34, 211, 238, 0.56)',
    primaryAccent: '#22D3EE',
    accentSoft: '#A5F3FC',
    profitColor: '#22C55E',
    profitBg: '#052E16',
    lossColor: '#EF4444',
    lossBg: '#450A0A',
    neutralText: '#F0FDFF',
    mutedText: '#BFD8DF',
    ...BASE_FONTS,
  },
  neutral: {
    id: 'obsidian_bullion_gold',
    name: 'Neutral Slate',
    primaryBg: '#121316',
    primarySurface: '#1D1F24',
    primaryBorderRgba: 'rgba(203, 213, 225, 0.45)',
    primaryAccent: '#CBD5E1',
    accentSoft: '#E2E8F0',
    profitColor: '#22C55E',
    profitBg: '#052E16',
    lossColor: '#EF4444',
    lossBg: '#450A0A',
    neutralText: '#F8FAFC',
    mutedText: '#94A3B8',
    ...BASE_FONTS,
  },
};

function makeTemplate(frameMode: string) {
  return DOC_RENDER_TEMPLATES.find((t) => t.frameMode === frameMode) || DOC_RENDER_TEMPLATES[0];
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h * 60, s, l };
}

function analyzeFrameColors(buf: Buffer, width: number, height: number, channels: number) {
  const total = width * height;
  let emeraldPx = 0;
  let crimsonPx = 0;
  let cyanPx = 0;
  let goldPx = 0;
  let chromaticPx = 0;
  for (let i = 0; i < total; i++) {
    const off = i * channels;
    const r = buf[off];
    const g = buf[off + 1];
    const b = buf[off + 2];
    const { h, s, l } = rgbToHsl(r, g, b);
    if (s >= 0.14 && l >= 0.03 && l <= 0.90) {
      chromaticPx++;
      if (h >= 120 && h <= 172) emeraldPx++;
      if (h <= 22 || h >= 335) crimsonPx++;
      if (h >= 176 && h <= 215) cyanPx++;
      if (h >= 34 && h <= 62) goldPx++;
    }
  }
  return {
    total,
    chromaticPx,
    emeraldPct: Number(((emeraldPx / total) * 100).toFixed(2)),
    crimsonPct: Number(((crimsonPx / total) * 100).toFixed(2)),
    cyanPct: Number(((cyanPx / total) * 100).toFixed(2)),
    goldPct: Number(((goldPx / total) * 100).toFixed(2)),
  };
}

function extractCssNumber(html: string, re: RegExp): number {
  const m = html.match(re);
  assert.ok(m, `Expected pattern ${re} to match in generated HTML`);
  return Number(m[1]);
}

function extractFramePngFromMp4(mp4Path: string, seekSec: number, outPng: string): void {
  execFileSync(
    'ffmpeg',
    ['-y', '-ss', String(seekSec), '-i', mp4Path, '-frames:v', '1', outPng],
    { stdio: 'pipe' }
  );
}

test('1. Presets remain intact (30 video templates, 52 thumbnail styles)', () => {
  assert.equal(DOC_RENDER_TEMPLATES.length, 30);
  assert.equal(THUMBNAIL_STYLES_52.length, 52);
});

test('2. Theme tokens & derived CSS vars prevent emerald/gold leakage across Emerald, Crimson, Cyan, Neutral', () => {
  const template = makeTemplate('full_bleed');

  // Neutral desaturated accent must NOT be silently overwritten to gold!
  const neutralTokens = buildTemplateTokens(template, THEMES.neutral);
  assert.equal(neutralTokens.accent, '#CBD5E1');
  assert.equal(neutralTokens.highlight, '#E2E8F0');
  assert.equal(neutralTokens.onAccent, '#090D16');

  // Dark crimson accent must be preserved AND receive light contrasting foreground text!
  const crimsonTokens = buildTemplateTokens(template, THEMES.crimson);
  assert.equal(crimsonTokens.accent, '#DC2626');
  assert.equal(crimsonTokens.highlight, '#FCA5A5');
  assert.equal(crimsonTokens.onAccent, '#F8FAFC');
  assert.equal(crimsonTokens.onHighlight, '#090D16');
  assert.equal(pickContrastingForeground('#F5C542'), '#090D16');
  assert.equal(pickContrastingForeground('#22D3EE'), '#090D16');
  assert.equal(pickContrastingForeground('#B91C1C'), '#F8FAFC');

  const emeraldGoldRe = /rgba\(\s*(11,\s*22,\s*18|16,\s*33,\s*27|18,\s*36,\s*29|20,\s*42,\s*34|24,\s*48,\s*39|8,\s*15,\s*12|9,\s*14,\s*13|245,\s*197,\s*66|253,\s*230,\s*138|184,\s*134,\s*45)\b|#(0B1612|10211B|F5C542|FDE68A|B8862D)\b/i;

  for (const themeKey of ['crimson', 'cyan', 'neutral'] as const) {
    const brandTheme = THEMES[themeKey];
    const htmls = [
      buildBreakdownBackdropCompositionHtml({
        label: '₹500 करोड़ का कर्ज़ संकट',
        subLabel: 'राजस्व -42% और मार्जिन 18%',
        assetType: 'ledger_canvas',
        template,
        brandTheme,
        durationSec: 2.0,
        width: 1280,
        height: 720,
        holdAtEnd: true,
      }),
      buildDataGraphicCompositionHtml({
        dataGraphic: {
          type: 'timeline_callout',
          title: 'समयरेखा',
          dataPoints: [{ label: '2020', value: 100 }, { label: '2024', value: 240 }],
          unit: ' Cr',
        },
        position: 'top_right',
        template,
        brandTheme,
        durationSec: 2.0,
        width: 1280,
        height: 720,
        holdAtEnd: true,
      }),
      buildSplitComparisonCompositionHtml({
        card: {
          title: 'तुलना',
          left: { label: 'पहले', value: '₹100 Cr', sentiment: 'neutral' },
          right: { label: 'अब', value: '₹240 Cr', sentiment: 'neutral' },
          startSec: 0,
          durationSec: 2.0,
        },
        template,
        brandTheme,
        durationSec: 2.0,
        width: 1280,
        height: 720,
        holdAtEnd: true,
      }),
      buildChapterCardCompositionHtml({
        chapterNum: 2,
        label: 'असली खेल',
        template,
        brandTheme,
        durationSec: 1.5,
        width: 1280,
        height: 720,
        holdAtEnd: true,
      }),
      buildBoldTextBeatCompositionHtml({
        headline: '₹500 करोड़ का झटका',
        subLabel: 'KEY INSIGHT',
        template,
        brandTheme,
        durationSec: 1.5,
        width: 1280,
        height: 720,
        holdAtEnd: true,
      }),
      buildIconCalloutCompositionHtml({
        icon: 'scale_compare',
        headline: 'बाज़ार हिस्सेदारी',
        statLabel: '42%',
        sentiment: 'neutral',
        template,
        brandTheme,
        durationSec: 1.5,
        width: 1280,
        height: 720,
        holdAtEnd: true,
      }),
      buildNumberPopInCompositionHtml({
        event: {
          id: 'np_test_1',
          rawText: '₹1,200 Cr',
          displayValue: '₹1,200 Cr',
          sentiment: 'neutral',
          sentimentTag: 'DATA',
          contextLabel: 'राजस्व',
          triggerSec: 0,
          durationSec: 1.5,
          charIndex: 0,
          sfxKind: 'number_pop',
        },
        position: 'top_right',
        template,
        brandTheme,
        durationSec: 1.5,
        width: 1280,
        height: 720,
        holdAtEnd: true,
      }),
      buildLowerThirdCompositionHtml({
        lowerThird: { title: 'वित्तीय रिपोर्ट', subtitle: 'स्रोत: वार्षिक विवरण' },
        template,
        brandTheme,
        durationSec: 1.5,
        width: 1280,
        height: 720,
        holdAtEnd: true,
      }),
      buildPatternInterruptCompositionHtml({
        headline: 'अब असली सच देखिए',
        tag: 'WAIT',
        template,
        brandTheme,
        durationSec: 1.2,
        width: 1280,
        height: 720,
        holdAtEnd: true,
      }),
      buildCaptionTrackCompositionHtml({
        beats: [{ text: 'यह ₹500 करोड़ का सच है', startSec: 0, endSec: 1.5 }],
        template,
        brandTheme,
        isHook: true,
        highlightWords: ['₹500'],
        durationSec: 1.8,
        width: 1280,
        height: 720,
      }),
      ...(['classic_vault', 'split_accent_band', 'editorial_framed_card', 'minimal_cinematic', 'spotlight_emblem'] as const).map((variant) =>
        buildOutroEndCardCompositionHtml({
          ctaLine: 'सब्सक्राइब करें',
          variant,
          template,
          brandTheme,
          durationSec: 2.5,
          width: 1280,
          height: 720,
          holdAtEnd: true,
        })
      ),
    ];

    for (const html of htmls) {
      assert.doesNotMatch(
        html,
        emeraldGoldRe,
        `Found leaked hardcoded emerald/gold literal in ${themeKey} composition!`
      );
      assert.match(html, /--hf-bg-92:/);
      assert.match(html, /--hf-bg-86:/);
      assert.match(html, /--hf-surface-90:/);
      assert.match(html, /--hf-accent-12:/);
      assert.match(html, /--hf-accent-38:/);
      assert.match(html, /--hf-on-accent:/);
      assert.match(html, /--hf-scale:/);
    }
  }
});

test('3. Proportional scaling helper and CSS dimensions across 720p, 1080p, portrait, and frame modes', () => {
  assert.equal(computeCompositionScale(1920, 1080), 1);
  assert.equal(computeCompositionScale(1080, 1920), 1);
  assert.equal(computeCompositionScale(1280, 720), Number((720 / 1080).toFixed(4)));
  assert.equal(scalePx(18, 1920, 1080, 10), 18);
  assert.equal(scalePx(18, 1280, 720, 10), 12);
  assert.equal(scalePx(72, 1280, 720, 42), 48);

  const frameModes = ['full_bleed', 'split_frame_left', 'split_frame_right', 'polaroid_archive', 'letterbox_239'];
  for (const mode of frameModes) {
    const tpl = makeTemplate(mode);
    const html720 = buildBreakdownBackdropCompositionHtml({
      label: 'राजस्व विश्लेषण',
      subLabel: '₹500 Cr | 42%',
      assetType: 'ledger_canvas',
      template: tpl,
      brandTheme: THEMES.crimson,
      durationSec: 1.5,
      width: 1280,
      height: 720,
      holdAtEnd: true,
    });
    const html1080 = buildBreakdownBackdropCompositionHtml({
      label: 'राजस्व विश्लेषण',
      subLabel: '₹500 Cr | 42%',
      assetType: 'ledger_canvas',
      template: tpl,
      brandTheme: THEMES.crimson,
      durationSec: 1.5,
      width: 1920,
      height: 1080,
      holdAtEnd: true,
    });
    const htmlPort = buildBreakdownBackdropCompositionHtml({
      label: 'राजस्व विश्लेषण',
      subLabel: '₹500 Cr | 42%',
      assetType: 'ledger_canvas',
      template: tpl,
      brandTheme: THEMES.crimson,
      durationSec: 1.5,
      width: 1080,
      height: 1920,
      holdAtEnd: true,
    });

    const r720 = extractCssNumber(html720, /\.bd-frame\s*\{[^}]*border-radius:\s*(\d+)px/s);
    const r1080 = extractCssNumber(html1080, /\.bd-frame\s*\{[^}]*border-radius:\s*(\d+)px/s);
    const rPort = extractCssNumber(htmlPort, /\.bd-frame\s*\{[^}]*border-radius:\s*(\d+)px/s);
    assert.ok(r720 < r1080, `Expected 720p radius (${r720}) < 1080p radius (${r1080}) for ${mode}`);
    assert.equal(rPort, r1080, `Portrait 1080x1920 and 1920x1080 share minDim=1080 for ${mode}`);

    const rule720 = extractCssNumber(html720, /\.bd-rule\s*\{[^}]*width:\s*(\d+)px/s);
    const rule1080 = extractCssNumber(html1080, /\.bd-rule\s*\{[^}]*width:\s*(\d+)px/s);
    assert.equal(rule720, 80);
    assert.equal(rule1080, 120);

    // Check pattern interrupt framed window containment & proportional radius/tag
    const pi720 = buildPatternInterruptCompositionHtml({
      headline: 'महत्वपूर्ण मोड़',
      tag: 'TWIST',
      template: tpl,
      brandTheme: THEMES.cyan,
      durationSec: 1.2,
      width: 1280,
      height: 720,
      holdAtEnd: true,
    });
    const pi1080 = buildPatternInterruptCompositionHtml({
      headline: 'महत्वपूर्ण मोड़',
      tag: 'TWIST',
      template: tpl,
      brandTheme: THEMES.cyan,
      durationSec: 1.2,
      width: 1920,
      height: 1080,
      holdAtEnd: true,
    });
    const piBorder720 = extractCssNumber(pi720, /border-top:\s*(\d+)px/s);
    const piBorder1080 = extractCssNumber(pi1080, /border-top:\s*(\d+)px/s);
    assert.ok(piBorder720 < piBorder1080, `PI border scales proportionally for ${mode}`);

    // IconCallout badge & SVG proportional scaling
    const ic720 = buildIconCalloutCompositionHtml({
      icon: 'profit_up',
      headline: 'लाभ वृद्धि',
      statLabel: '+34%',
      sentiment: 'profit',
      template: tpl,
      brandTheme: THEMES.emerald,
      durationSec: 1.2,
      width: 1280,
      height: 720,
      holdAtEnd: true,
    });
    const ic1080 = buildIconCalloutCompositionHtml({
      icon: 'profit_up',
      headline: 'लाभ वृद्धि',
      statLabel: '+34%',
      sentiment: 'profit',
      template: tpl,
      brandTheme: THEMES.emerald,
      durationSec: 1.2,
      width: 1920,
      height: 1080,
      holdAtEnd: true,
    });
    assert.equal(extractCssNumber(ic720, /\.ic-badge\s*\{[^}]*width:\s*(\d+)px/s), 48);
    assert.equal(extractCssNumber(ic1080, /\.ic-badge\s*\{[^}]*width:\s*(\d+)px/s), 72);
    assert.equal(extractCssNumber(ic720, /class="ic-svg"[^>]*width="(\d+)"/), 28);
    assert.equal(extractCssNumber(ic1080, /class="ic-svg"[^>]*width="(\d+)"/), 42);
  }
});

test('4. Cinema HyperFrames render quality selection respects resolution, memory, and budget', () => {
  // Detect memory works and returns positive MB on Linux container
  const memMb = detectEffectiveMemoryMb();
  assert.ok(memMb >= 512, `Expected positive container memory MB, got ${memMb}`);

  // Cinema 1080p with sufficient memory and budget -> standard
  assert.equal(
    resolveHyperframesRenderQuality({
      renderMode: 'cinema',
      is720Cinema: false,
      width: 1920,
      height: 1080,
      availableMemoryMb: 4096,
      remainingBudgetMs: 315_000,
    }),
    'standard'
  );
  // Cinema 1080p portrait -> standard
  assert.equal(
    resolveHyperframesRenderQuality({
      renderMode: 'cinema',
      is720Cinema: false,
      width: 1080,
      height: 1920,
      availableMemoryMb: 4096,
      remainingBudgetMs: 315_000,
    }),
    'standard'
  );
  // Fast mode -> draft
  assert.equal(
    resolveHyperframesRenderQuality({
      renderMode: 'fast',
      is720Cinema: false,
      width: 1280,
      height: 720,
      availableMemoryMb: 8192,
      remainingBudgetMs: 315_000,
    }),
    'draft'
  );
  // Cinema 720p -> draft
  assert.equal(
    resolveHyperframesRenderQuality({
      renderMode: 'cinema_720',
      is720Cinema: true,
      width: 1280,
      height: 720,
      availableMemoryMb: 8192,
      remainingBudgetMs: 315_000,
    }),
    'draft'
  );
  // Low-memory environment -> draft
  assert.equal(
    resolveHyperframesRenderQuality({
      renderMode: 'cinema',
      is720Cinema: false,
      width: 1920,
      height: 1080,
      availableMemoryMb: 2048,
      remainingBudgetMs: 315_000,
    }),
    'draft'
  );
  // Low remaining budget -> draft
  assert.equal(
    resolveHyperframesRenderQuality({
      renderMode: 'cinema',
      is720Cinema: false,
      width: 1920,
      height: 1080,
      availableMemoryMb: 4096,
      remainingBudgetMs: 60_000,
    }),
    'draft'
  );
});

test('5. Per-act budget reservation prevents early-act starvation and protects outro reserve', () => {
  // (a) Short documentary (2 acts, 4 scenes, fast mode 120s budget, 45s outro reserve)
  const shortPlan = allocatePerActHyperframesBudgets({
    sceneActIds: ['act_1', 'act_1', 'act_2', 'act_2'],
    totalBudgetMs: 120_000,
    outroReserveMs: 45_000,
  });
  const shortSum = Object.values(shortPlan.acts).reduce((s, a) => s + a.allocatedMs, 0);
  assert.equal(shortPlan.scenePoolMs, 75_000);
  assert.ok(shortSum <= shortPlan.scenePoolMs);
  assert.equal(shortPlan.acts.act_1.allocatedMs, 37_500);
  assert.equal(shortPlan.acts.act_2.allocatedMs, 37_500);

  // (b) Long documentary (>12 scenes: 14 scenes across 5 acts, cinema 360s budget, 45s outro reserve)
  const longActs = [
    'act_1', 'act_1', 'act_1',
    'act_2', 'act_2', 'act_2',
    'act_3', 'act_3', 'act_3',
    'act_4', 'act_4', 'act_4',
    'act_5', 'act_5',
  ];
  const longPlan = allocatePerActHyperframesBudgets({
    sceneActIds: longActs,
    totalBudgetMs: 360_000,
    outroReserveMs: 45_000,
  });
  const longSum = Object.values(longPlan.acts).reduce((s, a) => s + a.allocatedMs, 0);
  assert.equal(longPlan.scenePoolMs, 315_000);
  assert.ok(longSum <= longPlan.scenePoolMs);
  for (const actId of ['act_1', 'act_2', 'act_3', 'act_4', 'act_5']) {
    assert.ok(longPlan.acts[actId].allocatedMs >= 37_800, `${actId} should receive fair share`);
  }

  // (c) Unequal acts (1 / 6 / 2 / 3 scenes)
  const unequalPlan = allocatePerActHyperframesBudgets({
    sceneActIds: ['act_1', 'act_2', 'act_2', 'act_2', 'act_2', 'act_2', 'act_2', 'act_3', 'act_3', 'act_4', 'act_4', 'act_4'],
    totalBudgetMs: 360_000,
    outroReserveMs: 45_000,
  });
  const unequalSum = Object.values(unequalPlan.acts).reduce((s, a) => s + a.allocatedMs, 0);
  assert.ok(unequalSum <= unequalPlan.scenePoolMs);
  assert.ok(unequalPlan.acts.act_1.allocatedMs >= 37_800, 'Tiny act_1 must still get fair floor');
  assert.ok(unequalPlan.acts.act_2.allocatedMs > unequalPlan.acts.act_4.allocatedMs);
  assert.ok(unequalPlan.acts.act_4.allocatedMs > unequalPlan.acts.act_3.allocatedMs);
  assert.ok(unequalPlan.acts.act_3.allocatedMs > unequalPlan.acts.act_1.allocatedMs);

  // (d) Early act exhaustion does NOT starve later act, and global exhaustion + outro reserve are enforced
  recordActHyperframesUsage(shortPlan, 'act_1', 38_000);
  assert.equal(shortPlan.acts.act_1.exhausted, true);
  assert.equal(
    canRunActHyperframesWithinBudget({
      graphicsEngine: 'hybrid_hyperframes',
      aborted: false,
      hfElapsedMs: 38_000,
      plan: shortPlan,
      actId: 'act_1',
    }),
    false
  );
  assert.equal(
    canRunActHyperframesWithinBudget({
      graphicsEngine: 'hybrid_hyperframes',
      aborted: false,
      hfElapsedMs: 38_000,
      plan: shortPlan,
      actId: 'act_2',
    }),
    true
  );

  // Global scene pool exhausted at 75_000ms -> scene denied, outro ALLOWED (uses 45_000ms reserve!)
  assert.equal(
    canRunActHyperframesWithinBudget({
      graphicsEngine: 'hybrid_hyperframes',
      aborted: false,
      hfElapsedMs: 75_000,
      plan: shortPlan,
      actId: 'act_2',
    }),
    false
  );
  assert.equal(
    canRunHyperframesWithinBudget({
      graphicsEngine: 'hybrid_hyperframes',
      aborted: false,
      hfElapsedMs: 75_000,
      budgetMs: 120_000,
      reserveMs: 0,
    }),
    true
  );
  assert.equal(
    canRunHyperframesWithinBudget({
      graphicsEngine: 'hybrid_hyperframes',
      aborted: false,
      hfElapsedMs: 120_000,
      budgetMs: 120_000,
      reserveMs: 0,
    }),
    false
  );

  // Verify stats.byKind shape stays strictly { ok, fallback, ms } while actBudgets & renderQuality work
  const stats = createEmptyHyperframesStats();
  stats.renderQuality = 'standard';
  recordHyperframesStat(stats, 'data_graphic', { ok: true, durationMs: 1200, cached: false, attempts: 1 });
  stats.actBudgets = snapshotActBudgetsForStats(shortPlan);
  assert.deepEqual(stats.byKind.data_graphic, { ok: 1, fallback: 0, ms: 1200 });
  assert.equal(stats.actBudgets.act_1.exhausted, true);
  assert.equal(stats.actBudgets.act_2.exhausted, false);
});

test('6. Live headless Chromium verifies zero emerald leakage for Crimson & Cyan and 720p vs 1080p scaling', async (t) => {
  const avail = getHyperframesAvailability();
  if (!avail.available) {
    t.skip(`HyperFrames Chromium unavailable: ${avail.reason}`);
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf_phase3_rem_'));
  const cacheDir = path.join(tmpDir, 'cache');
  const template = makeTemplate('full_bleed');

  try {
    const measurements: Record<string, ReturnType<typeof analyzeFrameColors>> = {};
    for (const themeKey of ['emerald', 'crimson', 'cyan', 'neutral'] as const) {
      const html = buildBreakdownBackdropCompositionHtml({
        label: '₹500 करोड़ का विश्लेषण',
        subLabel: 'राजस्व वृद्धि 42% · मार्जिन 18%',
        assetType: 'ledger_canvas',
        template,
        brandTheme: THEMES[themeKey],
        durationSec: 1.2,
        width: 1280,
        height: 720,
        holdAtEnd: true,
      });
      const outMp4 = path.join(tmpDir, `bd_${themeKey}.mp4`);
      const res = await renderHyperframesClip({
        html,
        outputPath: outMp4,
        format: 'mp4',
        fps: 12,
        quality: 'draft',
        maxRenderMs: 35_000,
        workRoot: tmpDir,
        cache: false,
        cacheDir,
      });
      assert.equal(res.ok, true, `Expected ${themeKey} render ok, got ${res.fallbackReason}`);
      const framePng = path.join(tmpDir, `bd_${themeKey}.png`);
      extractFramePngFromMp4(outMp4, 0.9, framePng);
      const { data, info } = await sharp(framePng).raw().toBuffer({ resolveWithObject: true });
      measurements[themeKey] = analyzeFrameColors(data, info.width, info.height, info.channels);
    }

    // Crimson & Cyan MUST have ~0% emerald leak (previously 23.56%!) and carry their own dominant hues
    assert.ok(
      measurements.crimson.emeraldPct <= 0.5,
      `Crimson emerald leak too high: ${measurements.crimson.emeraldPct}%`
    );
    assert.ok(
      measurements.crimson.crimsonPct >= 50,
      `Crimson frame should be dominated by crimson hue, got ${measurements.crimson.crimsonPct}%`
    );
    assert.ok(
      measurements.cyan.emeraldPct <= 0.5,
      `Cyan emerald leak too high: ${measurements.cyan.emeraldPct}%`
    );
    assert.ok(
      measurements.cyan.cyanPct >= 50,
      `Cyan frame should be dominated by cyan hue, got ${measurements.cyan.cyanPct}%`
    );
    assert.ok(
      measurements.neutral.emeraldPct <= 0.5,
      `Neutral emerald leak too high: ${measurements.neutral.emeraldPct}%`
    );
    assert.ok(
      measurements.neutral.goldPct <= 0.5,
      `Neutral gold leak too high: ${measurements.neutral.goldPct}%`
    );
    assert.ok(
      measurements.emerald.emeraldPct >= 50,
      `Emerald theme should preserve emerald canvas, got ${measurements.emerald.emeraldPct}%`
    );

    // Live 1080p standard quality sanity check
    const html1080 = buildBreakdownBackdropCompositionHtml({
      label: '₹500 करोड़ का विश्लेषण',
      subLabel: 'राजस्व वृद्धि 42%',
      assetType: 'ledger_canvas',
      template,
      brandTheme: THEMES.crimson,
      durationSec: 1.0,
      width: 1920,
      height: 1080,
      holdAtEnd: true,
    });
    const out1080 = path.join(tmpDir, 'bd_crimson_1080_std.mp4');
    const res1080 = await renderHyperframesClip({
      html: html1080,
      outputPath: out1080,
      format: 'mp4',
      fps: 12,
      quality: 'standard',
      maxRenderMs: 45_000,
      workRoot: tmpDir,
      cache: false,
      cacheDir,
    });
    assert.equal(res1080.ok, true, `Expected 1080p standard render ok, got ${res1080.fallbackReason}`);
    const frame1080 = path.join(tmpDir, 'bd_crimson_1080_std.png');
    extractFramePngFromMp4(out1080, 0.75, frame1080);
    const meta1080 = await sharp(frame1080).metadata();
    assert.equal(meta1080.width, 1920);
    assert.equal(meta1080.height, 1080);
    const { data: d1080, info: i1080 } = await sharp(frame1080).raw().toBuffer({ resolveWithObject: true });
    const m1080 = analyzeFrameColors(d1080, i1080.width, i1080.height, i1080.channels);
    assert.ok(m1080.emeraldPct <= 0.5, `1080p Crimson emerald leak too high: ${m1080.emeraldPct}%`);

    console.log('[Phase3Remediation] Live Chromium measurements:', JSON.stringify({ ...measurements, crimson1080Std: m1080 }));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('7. actId normalization prevents duplicate buckets and fail-closes unknown/empty act IDs', () => {
  assert.equal(normalizeHyperframesActId('  act_2\t', 'act_1'), 'act_2');
  assert.equal(normalizeHyperframesActId('   ', 'act_fallback'), 'act_fallback');
  assert.equal(normalizeHyperframesActId('', ''), '');

  const plan = allocatePerActHyperframesBudgets({
    sceneActIds: ['  act_1  ', 'act_1', '\tact_2 ', '   '],
    totalBudgetMs: 120_000,
    outroReserveMs: 45_000,
  });

  // Trimmed act_1 combines ['  act_1  ', 'act_1', '   '->'act_1'] = 3 scenes, act_2 = 1 scene; no whitespace keys exist
  assert.deepEqual(Object.keys(plan.acts).sort(), ['act_1', 'act_2']);
  assert.equal(plan.acts.act_1.sceneCount, 3);
  assert.equal(plan.acts.act_2.sceneCount, 1);

  // Padded query normalizes to exact allocated bucket
  assert.equal(
    canRunActHyperframesWithinBudget({
      graphicsEngine: 'hybrid_hyperframes',
      aborted: false,
      hfElapsedMs: 1000,
      plan,
      actId: '  act_1  ',
    }),
    true
  );

  // Unknown, blank, whitespace-only, or prototype property queries MUST fail closed (never bypass budget!)
  for (const invalidActId of ['', '   ', 'unknown_act', 'act_999', '__proto__', 'constructor']) {
    assert.equal(
      canRunActHyperframesWithinBudget({
        graphicsEngine: 'hybrid_hyperframes',
        aborted: false,
        hfElapsedMs: 1000,
        plan,
        actId: invalidActId,
      }),
      false,
      `Expected unknown/invalid actId "${invalidActId}" to return false`
    );
  }

  // Recording usage with padded ID charges the normalized bucket and respects exhaustion
  recordActHyperframesUsage(plan, ' act_2 ', plan.acts.act_2.allocatedMs + 100);
  assert.equal(plan.acts.act_2.exhausted, true);
  assert.equal(
    canRunActHyperframesWithinBudget({
      graphicsEngine: 'hybrid_hyperframes',
      aborted: false,
      hfElapsedMs: 25_000,
      plan,
      actId: '\tact_2',
    }),
    false
  );
  // Recording unknown/empty act ID is a safe no-op
  recordActHyperframesUsage(plan, '   ', 10_000);
  recordActHyperframesUsage(plan, 'nonexistent_act', 10_000);
  assert.equal(plan.acts.act_1.usedMs, 0);
});

test('8. Proportional .bd-grid drift and zero ungridded edge strips across 480p, 540p, 720p, and 1080p in live Chromium', async (t) => {
  const resolutions = [
    { name: '480p', w: 854, h: 480 },
    { name: '540p', w: 960, h: 540 },
    { name: '720p', w: 1280, h: 720 },
    { name: '1080p', w: 1920, h: 1080 },
  ];
  const tpl = makeTemplate('full_bleed');

  const drifts: Array<{ name: string; inset: number; x: number; y: number }> = [];
  for (const r of resolutions) {
    const html = buildBreakdownBackdropCompositionHtml({
      label: 'वित्तीय विश्लेषण',
      subLabel: 'राजस्व 42%',
      assetType: 'ledger_canvas',
      template: tpl,
      brandTheme: THEMES.cyan,
      durationSec: 1.5,
      width: r.w,
      height: r.h,
      holdAtEnd: true,
    });
    const inset = extractCssNumber(html, /\.bd-grid\s*\{[^}]*inset:\s*-(\d+)px/s);
    const xMatch = html.match(/fromTo\('\.bd-grid'[^)]+\{\s*x:\s*(\d+),\s*y:\s*(\d+)/);
    assert.ok(xMatch, `${r.name}: expected .bd-grid fromTo tween`);
    const driftX = Number(xMatch[1]);
    const driftY = Number(xMatch[2]);
    assert.ok(inset >= driftX + 8 && inset >= driftY + 8, `${r.name}: inset (${inset}) must exceed drift (${driftX}, ${driftY}) by >= 8px`);
    drifts.push({ name: r.name, inset, x: driftX, y: driftY });
  }
  assert.ok(drifts[0].x < drifts[1].x && drifts[1].x < drifts[2].x && drifts[2].x < drifts[3].x, `Expected monotonic X drift across 480p->1080p: ${JSON.stringify(drifts)}`);
  assert.ok(drifts[0].y < drifts[1].y && drifts[1].y < drifts[2].y && drifts[2].y < drifts[3].y, `Expected monotonic Y drift across 480p->1080p: ${JSON.stringify(drifts)}`);

  const avail = getHyperframesAvailability();
  if (!avail.available || !avail.chromePath || !avail.gsapPath) {
    t.skip(`HyperFrames Chromium unavailable: ${avail.reason}`);
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf_grid_check_'));
  let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;
  try {
    fs.copyFileSync(avail.gsapPath, path.join(tmpDir, 'gsap.min.js'));
    fs.mkdirSync(path.join(tmpDir, 'fonts'), { recursive: true });
    if (avail.fontDir) {
      for (const f of fs.readdirSync(avail.fontDir)) {
        if (f.endsWith('.ttf')) fs.copyFileSync(path.join(avail.fontDir, f), path.join(tmpDir, 'fonts', f));
      }
    }

    browser = await puppeteer.launch({
      executablePath: avail.chromePath,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    });

    const chromiumGridMeasurements: Array<Record<string, unknown>> = [];
    for (const r of resolutions) {
      const html = buildBreakdownBackdropCompositionHtml({
        label: 'वित्तीय विश्लेषण',
        subLabel: 'राजस्व 42%',
        assetType: 'ledger_canvas',
        template: tpl,
        brandTheme: THEMES.cyan,
        durationSec: 1.2,
        width: r.w,
        height: r.h,
        holdAtEnd: true,
      });
      const htmlPath = path.join(tmpDir, `grid_${r.name}.html`);
      fs.writeFileSync(htmlPath, html, 'utf8');

      const page = await browser.newPage();
      await page.setViewport({ width: r.w, height: r.h, deviceScaleFactor: 1 });
      await page.goto(`file://${htmlPath}`, { waitUntil: 'load' });
      await page.evaluate(() => (document as unknown as { fonts: { ready: Promise<void> } }).fonts.ready);

      for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
        const bounds = await page.evaluate((pFrac: number) => {
          const w = window as unknown as { __timelines?: Record<string, { seek: (t: number) => void; duration: () => number }> };
          const tl = w.__timelines && Object.values(w.__timelines)[0];
          if (tl) {
            tl.seek(tl.duration() * pFrac);
          }
          const canvas = document.querySelector('.bd-canvas')!.getBoundingClientRect();
          const grid = document.querySelector('.bd-grid')!.getBoundingClientRect();
          return {
            canvas: { left: canvas.left, top: canvas.top, right: canvas.right, bottom: canvas.bottom },
            grid: { left: grid.left, top: grid.top, right: grid.right, bottom: grid.bottom },
          };
        }, frac);

        assert.ok(bounds.grid.left <= bounds.canvas.left, `${r.name}@${frac}: left edge exposed (${bounds.grid.left} > ${bounds.canvas.left})`);
        assert.ok(bounds.grid.top <= bounds.canvas.top, `${r.name}@${frac}: top edge exposed (${bounds.grid.top} > ${bounds.canvas.top})`);
        assert.ok(bounds.grid.right >= bounds.canvas.right, `${r.name}@${frac}: right edge exposed (${bounds.grid.right} < ${bounds.canvas.right})`);
        assert.ok(bounds.grid.bottom >= bounds.canvas.bottom, `${r.name}@${frac}: bottom edge exposed (${bounds.grid.bottom} < ${bounds.canvas.bottom})`);

        if (frac === 1) {
          chromiumGridMeasurements.push({ res: r.name, endGridRect: bounds.grid, canvasRect: bounds.canvas });
        }
      }
      await page.close();
    }
    console.log('[Phase3Remediation] Chromium .bd-grid end-frame coverage:', JSON.stringify(chromiumGridMeasurements));
  } finally {
    if (browser) await browser.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('9. Hardened render quality rejects NaN, Infinity, invalid memory/budget/dimensions and supports dynamic mid-render downgrade', () => {
  // Invalid / non-finite / negative availableMemoryMb -> always draft
  for (const badMem of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -1024, 1536, 2048]) {
    assert.equal(
      resolveHyperframesRenderQuality({
        renderMode: 'cinema',
        is720Cinema: false,
        width: 1920,
        height: 1080,
        availableMemoryMb: badMem,
        remainingBudgetMs: 300_000,
      }),
      'draft',
      `Expected availableMemoryMb=${String(badMem)} to resolve to draft`
    );
  }

  // Invalid / non-finite / insufficient remainingBudgetMs -> always draft
  for (const badBudget of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, 0, 89_999]) {
    assert.equal(
      resolveHyperframesRenderQuality({
        renderMode: 'cinema',
        is720Cinema: false,
        width: 1920,
        height: 1080,
        availableMemoryMb: 4096,
        remainingBudgetMs: badBudget,
      }),
      'draft',
      `Expected remainingBudgetMs=${String(badBudget)} to resolve to draft`
    );
  }

  // Invalid dimensions or min thresholds -> always draft
  for (const badDims of [
    { w: Number.NaN, h: 1080 },
    { w: 1920, h: Number.POSITIVE_INFINITY },
    { w: 0, h: 1080 },
    { w: -1920, h: 1080 },
  ]) {
    assert.equal(
      resolveHyperframesRenderQuality({
        renderMode: 'cinema',
        is720Cinema: false,
        width: badDims.w,
        height: badDims.h,
        availableMemoryMb: 4096,
        remainingBudgetMs: 300_000,
      }),
      'draft'
    );
  }
  assert.equal(
    resolveHyperframesRenderQuality({
      renderMode: 'cinema',
      is720Cinema: false,
      width: 1920,
      height: 1080,
      availableMemoryMb: 4096,
      remainingBudgetMs: 300_000,
      minMemoryMb: Number.NaN,
    }),
    'draft'
  );

  // Mid-render budget exhaustion dynamically downgrades subsequent capture calls without mutating prior decision
  const preCapture = resolveHyperframesRenderQuality({
    renderMode: 'cinema',
    is720Cinema: false,
    width: 1920,
    height: 1080,
    availableMemoryMb: 4096,
    remainingBudgetMs: 120_000,
  });
  const afterDrop = resolveHyperframesRenderQuality({
    renderMode: 'cinema',
    is720Cinema: false,
    width: 1920,
    height: 1080,
    availableMemoryMb: 4096,
    remainingBudgetMs: 45_000,
  });
  assert.equal(preCapture, 'standard');
  assert.equal(afterDrop, 'draft');
});

test('10. Explicit brand accents validate visibility/hex syntax while template-only callers preserve template hue', () => {
  const tplCrimson = DOC_RENDER_TEMPLATES.find((t) => t.id === 'breaking_broadcast')!;
  const tplCyan = DOC_RENDER_TEMPLATES.find((t) => t.id === 'bloomberg_terminal')!;
  const tplSlate = DOC_RENDER_TEMPLATES.find((t) => t.id === 'executive_noir')!;
  assert.ok(tplCrimson && tplCyan && tplSlate);

  // Invalid accent ('banana') must be rejected cleanly and never enter CSS
  const invalidTheme: SignatureBrandThemeConfig = {
    ...THEMES.emerald,
    primaryAccent: 'banana',
    accentSoft: '#FCA5A5',
    primaryBg: '#1A0B0E',
    primarySurface: '#2A1016',
  };
  const invalidTokens = buildTemplateTokens(tplSlate, invalidTheme);
  assert.notEqual(invalidTokens.accent.toLowerCase(), 'banana');
  assert.match(invalidTokens.accent, /^#[0-9a-f]{3,6}$/i);

  // Unreadable near-black accent ('#090D16') must be rejected due to dark-background contrast < 2.8
  const darkAccentTheme: SignatureBrandThemeConfig = {
    ...THEMES.emerald,
    primaryAccent: '#090D16',
    accentSoft: '#A5F3FC',
    primaryBg: '#0B1612',
    primarySurface: '#10211B',
  };
  const darkTokens = buildTemplateTokens(tplSlate, darkAccentTheme);
  assert.notEqual(darkTokens.accent.toUpperCase(), '#090D16');

  // Valid 3-digit shorthand ('#f00') must be preserved and parsed cleanly into RGBA vars
  const shortHexTheme: SignatureBrandThemeConfig = {
    ...THEMES.crimson,
    primaryAccent: '#f00',
  };
  const shortTokens = buildTemplateTokens(tplSlate, shortHexTheme);
  assert.equal(shortTokens.accent, '#f00');
  const shortHtml = buildChapterCardCompositionHtml({
    chapterNum: 1,
    label: 'टेस्ट',
    template: tplSlate,
    brandTheme: shortHexTheme,
    durationSec: 1.5,
    width: 1280,
    height: 720,
  });
  assert.ok(shortHtml.includes('--hf-accent-12: rgba(255, 0, 0, 0.12);'));

  // Template-only callers (brandTheme = null) preserve template hue rather than defaulting to gold #F5C542
  const crimsonTplTokens = buildTemplateTokens(tplCrimson, null);
  const cyanTplTokens = buildTemplateTokens(tplCyan, null);
  const slateTplTokens = buildTemplateTokens(tplSlate, null);
  assert.notEqual(crimsonTplTokens.accent, '#F5C542');
  assert.notEqual(cyanTplTokens.accent, '#F5C542');
  assert.equal(slateTplTokens.accent, '#64748B');
  // All 30 templates retain non-empty valid hex accent & highlight
  for (const tpl of DOC_RENDER_TEMPLATES) {
    const tk = buildTemplateTokens(tpl, null);
    assert.match(tk.accent, /^#[0-9a-f]{6}$/i);
    if (tpl.colorGrade.accentColor.toUpperCase() !== '#F5C542' && !tpl.id.includes('gold') && !tpl.id.includes('emerald')) {
      assert.notEqual(tk.accent.toUpperCase(), '#F5C542', `Template ${tpl.id} should preserve its hue instead of gold fallback`);
    }
  }
});

test('11. All 5 outro variants follow active brandTheme (Crimson, Cyan, Neutral, Emerald) in HTML and live Chromium including portrait', async (t) => {
  const variants = [
    'classic_vault',
    'split_accent_band',
    'editorial_framed_card',
    'minimal_cinematic',
    'spotlight_emblem',
  ] as const;
  const tpl = makeTemplate('full_bleed');
  const legacySlateOrGoldRe =
    /#(090D16|111827|1E293B|0B0F17|05070C|334155|18181B|161E2E|06090F|020408|2B3A55|0D1422|05080F)\b|rgba\(\s*(13,\s*19,\s*31|15,\s*23,\s*42|148,\s*163,\s*184)\b/i;

  for (const themeKey of ['crimson', 'cyan', 'neutral', 'emerald'] as const) {
    for (const variant of variants) {
      const html = buildOutroEndCardCompositionHtml({
        ctaLine: 'अगले विश्लेषण के लिए सब्सक्राइब करें',
        variant,
        template: tpl,
        brandTheme: THEMES[themeKey],
        durationSec: 2.0,
        width: 1280,
        height: 720,
        holdAtEnd: true,
      });
      const htmlWithoutRoot = html.replace(/:root\s*\{[^}]*\}/, '');
      assert.doesNotMatch(
        htmlWithoutRoot,
        legacySlateOrGoldRe,
        `Outro ${variant} (${themeKey}) contains hardcoded slate/navy fallback color`
      );
      assert.ok(html.includes(THEMES[themeKey].primaryBg), `Outro ${variant} (${themeKey}) missing primaryBg`);
      assert.ok(html.includes(THEMES[themeKey].primarySurface), `Outro ${variant} (${themeKey}) missing primarySurface`);
    }
  }

  const avail = getHyperframesAvailability();
  if (!avail.available) {
    t.skip(`HyperFrames Chromium unavailable: ${avail.reason}`);
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf_outro_all_'));
  const cacheDir = path.join(tmpDir, 'cache');
  const summary: Record<string, Record<string, { mp4: ReturnType<typeof analyzeFrameColors>; raw: ReturnType<typeof analyzeFrameColors> }>> = {};
  let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;
  try {
    fs.copyFileSync(avail.gsapPath!, path.join(tmpDir, 'gsap.min.js'));
    fs.mkdirSync(path.join(tmpDir, 'fonts'), { recursive: true });
    if (avail.fontDir) {
      for (const f of fs.readdirSync(avail.fontDir)) {
        if (f.endsWith('.ttf')) fs.copyFileSync(path.join(avail.fontDir, f), path.join(tmpDir, 'fonts', f));
      }
    }
    browser = await puppeteer.launch({
      executablePath: avail.chromePath!,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    });

    // Render ALL 5 outro variants across Crimson, Cyan, Neutral, and Emerald + Portrait (1080x1920)
    for (const variant of variants) {
      summary[variant] = {};
      for (const themeKey of ['crimson', 'cyan', 'neutral', 'emerald'] as const) {
        const html = buildOutroEndCardCompositionHtml({
          ctaLine: 'अगले विश्लेषण के लिए सब्सक्राइब करें',
          variant,
          template: tpl,
          brandTheme: THEMES[themeKey],
          durationSec: 1.5,
          width: 640,
          height: 360,
          holdAtEnd: true,
        });

        // 1) Lossless Chromium frame check (eliminates yuv420p chroma quantization noise)
        const htmlPath = path.join(tmpDir, `${variant}_${themeKey}.html`);
        fs.writeFileSync(htmlPath, html, 'utf8');
        const page = await browser.newPage();
        await page.setViewport({ width: 640, height: 360, deviceScaleFactor: 1 });
        await page.goto(`file://${htmlPath}`, { waitUntil: 'load' });
        await page.evaluate(() => (document as unknown as { fonts: { ready: Promise<void> } }).fonts.ready);
        await page.evaluate(() => {
          const w = window as unknown as { __timelines?: Record<string, { seek: (t: number) => void; duration: () => number }> };
          const tl = w.__timelines && Object.values(w.__timelines)[0];
          if (tl) tl.seek(tl.duration() * 0.8);
        });
        const rawShot = (await page.screenshot({ type: 'png' })) as Buffer;
        await page.close();
        const { data: rd, info: ri } = await sharp(rawShot).raw().toBuffer({ resolveWithObject: true });
        const rawStats = analyzeFrameColors(rd, ri.width, ri.height, ri.channels);

        // 2) End-to-end HyperFrames MP4 render
        const outMp4 = path.join(tmpDir, `${variant}_${themeKey}.mp4`);
        const res = await renderHyperframesClip({
          html,
          outputPath: outMp4,
          format: 'mp4',
          fps: 12,
          quality: 'draft',
          maxRenderMs: 30_000,
          workRoot: tmpDir,
          cache: false,
          cacheDir,
        });
        assert.equal(res.ok, true, `Expected ${variant}/${themeKey} outro render ok, got ${res.fallbackReason}`);
        const png = path.join(tmpDir, `${variant}_${themeKey}.png`);
        extractFramePngFromMp4(outMp4, 1.1, png);
        const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
        const stats = analyzeFrameColors(data, info.width, info.height, info.channels);
        summary[variant][themeKey] = { mp4: stats, raw: rawStats };

        if (themeKey === 'crimson') {
          assert.ok(rawStats.emeraldPct <= 0.1, `${variant}/crimson raw emerald leak: ${rawStats.emeraldPct}%`);
          assert.ok(stats.emeraldPct <= 0.5, `${variant}/crimson mp4 emerald leak: ${stats.emeraldPct}%`);
          assert.ok(stats.crimsonPct >= 45, `${variant}/crimson dominant crimson too low: ${stats.crimsonPct}%`);
          assert.ok(stats.cyanPct <= 1.0, `${variant}/crimson slate/blue leak too high: ${stats.cyanPct}%`);
        } else if (themeKey === 'cyan') {
          assert.ok(rawStats.emeraldPct <= 0.1, `${variant}/cyan raw emerald leak: ${rawStats.emeraldPct}%`);
          assert.ok(stats.emeraldPct <= 2.5, `${variant}/cyan mp4 emerald leak: ${stats.emeraldPct}%`);
          assert.ok(stats.cyanPct >= 45, `${variant}/cyan dominant cyan too low: ${stats.cyanPct}%`);
        } else if (themeKey === 'neutral') {
          assert.ok(rawStats.emeraldPct <= 0.1, `${variant}/neutral raw emerald leak: ${rawStats.emeraldPct}%`);
          assert.ok(stats.emeraldPct <= 0.5, `${variant}/neutral mp4 emerald leak: ${stats.emeraldPct}%`);
          assert.ok(stats.goldPct <= 0.5, `${variant}/neutral gold leak: ${stats.goldPct}%`);
        } else if (themeKey === 'emerald') {
          assert.ok(rawStats.emeraldPct >= 45 && stats.emeraldPct >= 45, `${variant}/emerald dominant emerald too low: ${stats.emeraldPct}%`);
        }
      }
    }

    // Also render Portrait 1080x1920 sample for the fixed spotlight_emblem variant in Crimson
    const portHtml = buildOutroEndCardCompositionHtml({
      ctaLine: 'अगले विश्लेषण के लिए सब्सक्राइब करें',
      variant: 'spotlight_emblem',
      template: tpl,
      brandTheme: THEMES.crimson,
      durationSec: 1.5,
      width: 1080,
      height: 1920,
      holdAtEnd: true,
    });
    const portMp4 = path.join(tmpDir, 'outro_portrait_crimson.mp4');
    const portRes = await renderHyperframesClip({
      html: portHtml,
      outputPath: portMp4,
      format: 'mp4',
      fps: 12,
      quality: 'draft',
      maxRenderMs: 35_000,
      workRoot: tmpDir,
      cache: false,
      cacheDir,
    });
    assert.equal(portRes.ok, true, `Expected portrait outro ok, got ${portRes.fallbackReason}`);
    const portPng = path.join(tmpDir, 'outro_portrait_crimson.png');
    extractFramePngFromMp4(portMp4, 1.1, portPng);
    const portMeta = await sharp(portPng).metadata();
    assert.equal(portMeta.width, 1080);
    assert.equal(portMeta.height, 1920);
    const { data: pd, info: pi } = await sharp(portPng).raw().toBuffer({ resolveWithObject: true });
    const portStats = analyzeFrameColors(pd, pi.width, pi.height, pi.channels);
    assert.ok(portStats.emeraldPct <= 0.5 && portStats.crimsonPct >= 45, `Portrait crimson outro stats unexpected: ${JSON.stringify(portStats)}`);

    console.log('[Phase3Remediation] All 5 outro variants live Chromium stats:', JSON.stringify({ summary, portraitCrimson: portStats }));
  } finally {
    if (browser) await browser.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
