import type { SignatureBrandThemeConfig } from '../../shared/brandThemeConfig';
import type { DocRenderTemplate } from '../../shared/docRenderTemplates';
import type {
  MBDataGraphicOverlay,
  MBLowerThirdOverlay,
  MBSceneBeat,
} from '../../shared/mbRahasyaTypes';
import type {
  FinancialValueSentiment,
  MotionIconKind,
  ScriptNumberPopEvent,
  SplitComparisonCardSpec,
} from '../../shared/scriptMotionGraphics';
import type { EdgeWordBoundary } from '../../shared/mbVaultQuality';
import type { MBOutroVariantId } from './mb_visual_service';
import { doBoxesOverlap } from './thumbnail_similarity';

export { doBoxesOverlap };
export type { MBOutroVariantId };

export type HyperframesCompositionTier = 'tier1_data' | 'tier2_captions' | 'tier3_brand';

export interface HyperframesTemplateTokens {
  templateId: string;
  primaryBg: string;
  primarySurface: string;
  primaryBorder: string;
  accent: string;
  highlight: string;
  onAccent: string;
  onHighlight: string;
  profit: string;
  profitBg: string;
  loss: string;
  lossBg: string;
  textPrimary: string;
  textMuted: string;
  frameMode: string;
  captionStyle: string;
  headerStyle: string;
}

export function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function clampDuration(sec: number, min = 0.5, max = 180): number {
  if (!Number.isFinite(sec)) return min;
  return Math.max(min, Math.min(max, Number(sec.toFixed(3))));
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const m = String(hex || '').trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const full = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function hexToRgba(hex: string, alpha: number, fallbackHex = '#0B1612'): string {
  const rgb = parseHexRgb(hex) || parseHexRgb(fallbackHex) || [11, 22, 18];
  const a = Math.max(0, Math.min(1, Number(alpha.toFixed(3))));
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`;
}

function relativeLuminance(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 0;
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2]);
}

function contrastRatio(lumA: number, lumB: number): number {
  const light = Math.max(lumA, lumB);
  const dark = Math.min(lumA, lumB);
  return (light + 0.05) / (dark + 0.05);
}

export function pickContrastingForeground(bgHex: string): string {
  const bgLum = relativeLuminance(bgHex);
  const darkFg = '#090D16';
  const lightFg = '#F8FAFC';
  const darkContrast = contrastRatio(bgLum, relativeLuminance(darkFg));
  const lightContrast = contrastRatio(bgLum, relativeLuminance(lightFg));
  return darkContrast >= lightContrast ? darkFg : lightFg;
}

export function computeCompositionScale(width: number, height: number): number {
  const minDim = Math.max(1, Math.min(width || 1080, height || 1080));
  return Number((minDim / 1080).toFixed(4));
}

export function scalePx(
  basePx: number,
  width: number,
  height: number,
  minPx = 1,
  maxPx?: number
): number {
  const scaled = Math.round(basePx * computeCompositionScale(width, height));
  const floored = Math.max(minPx, scaled);
  return typeof maxPx === 'number' ? Math.min(maxPx, floored) : floored;
}

function mixHexRgb(hexA: string, hexB: string, ratioB: number, fallbackHex = '#0B1612'): string {
  const a = parseHexRgb(hexA) || parseHexRgb(fallbackHex) || [11, 22, 18];
  const b = parseHexRgb(hexB) || [0, 0, 0];
  const t = Math.max(0, Math.min(1, Number.isFinite(ratioB) ? ratioB : 0));
  const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const r = clampByte(a[0] + (b[0] - a[0]) * t);
  const g = clampByte(a[1] + (b[1] - a[1]) * t);
  const bl = clampByte(a[2] + (b[2] - a[2]) * t);
  return `#${[r, g, bl].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

function expandHex6(hex: string): string | null {
  const rgb = parseHexRgb(hex);
  if (!rgb) return null;
  return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

function hexMetrics(hex: string): { lum: number; sat: number; valid: boolean } {
  const rgb = parseHexRgb(hex);
  if (!rgb) return { lum: 0, sat: 0, valid: false };
  const r = rgb[0] / 255;
  const g = rgb[1] / 255;
  const b = rgb[2] / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return { lum, sat, valid: true };
}

function liftHexLuminance(hex: string, targetLum = 0.435): string | null {
  const rgb = parseHexRgb(hex);
  if (!rgb) return null;
  const current = hexMetrics(hex);
  if (current.lum >= targetLum) return expandHex6(hex);
  const t = Math.max(0, Math.min(0.92, (targetLum - current.lum) / Math.max(0.05, 1 - current.lum)));
  const lifted = rgb.map((c) => Math.min(255, Math.ceil(c + t * (255 - c))));
  return `#${lifted.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

function isVisibleAccentOnBg(hex: string | undefined | null, bgHex: string, minContrast = 2.8): boolean {
  if (!hex || !parseHexRgb(hex)) return false;
  return contrastRatio(relativeLuminance(hex), relativeLuminance(bgHex)) >= minContrast;
}

function sanitizeHexColor(hex: string | undefined | null, fallback: string): string {
  if (hex && parseHexRgb(hex)) return hex.trim();
  return fallback;
}

function sanitizeBorderCss(rawBorder: string | undefined | null, accentHex: string, defaultAccent: string): string {
  const s = typeof rawBorder === 'string' ? rawBorder.trim() : '';
  if (s && !/[;{}<>]/.test(s) && /^(rgba?\([^)]+\)|#[0-9a-f]{3,8})$/i.test(s)) {
    return s;
  }
  return hexToRgba(accentHex, 0.56, defaultAccent);
}

export function buildTemplateTokens(
  template?: DocRenderTemplate | null,
  brandTheme?: SignatureBrandThemeConfig | null
): HyperframesTemplateTokens {
  const defaultAccent = '#F5C542';
  const defaultHighlight = '#FDE68A';
  const primaryBg = sanitizeHexColor(brandTheme?.primaryBg, '#0B1612');
  const primarySurface = sanitizeHexColor(brandTheme?.primarySurface, '#10211B');

  // Preserve template's own hue when valid (only gently lifting dark hues for dark-canvas visibility).
  const rawTplAccent = template?.colorGrade?.accentColor || '';
  const tplAm = hexMetrics(rawTplAccent);
  const resolvedTplAccent = tplAm.valid
    ? tplAm.lum >= 0.42
      ? (expandHex6(rawTplAccent) || defaultAccent)
      : tplAm.lum >= 0.12
        ? (liftHexLuminance(rawTplAccent, 0.435) || defaultAccent)
        : defaultAccent
    : defaultAccent;

  const rawTplHighlight = template?.colorGrade?.highlightColor || '';
  const tplHm = hexMetrics(rawTplHighlight);
  const resolvedTplHighlight = tplHm.valid
    ? tplHm.lum >= 0.48
      ? (expandHex6(rawTplHighlight) || defaultHighlight)
      : tplHm.lum >= 0.15
        ? (liftHexLuminance(rawTplHighlight, 0.50) || defaultHighlight)
        : defaultHighlight
    : defaultHighlight;

  const brandAccentVisible = isVisibleAccentOnBg(brandTheme?.primaryAccent, primaryBg, 2.8);
  const brandHighlightVisible = isVisibleAccentOnBg(brandTheme?.accentSoft, primaryBg, 2.8);

  const accent = brandTheme
    ? brandAccentVisible
      ? brandTheme.primaryAccent.trim()
      : brandHighlightVisible
        ? brandTheme.accentSoft.trim()
        : isVisibleAccentOnBg(resolvedTplAccent, primaryBg, 2.8)
          ? resolvedTplAccent
          : defaultAccent
    : resolvedTplAccent;

  const highlight = brandTheme
    ? brandHighlightVisible
      ? brandTheme.accentSoft.trim()
      : brandAccentVisible
        ? (liftHexLuminance(accent, 0.50) || accent)
        : isVisibleAccentOnBg(resolvedTplHighlight, primaryBg, 2.8)
          ? resolvedTplHighlight
          : defaultHighlight
    : resolvedTplHighlight;

  const primaryBorder = sanitizeBorderCss(brandTheme?.primaryBorderRgba, accent, defaultAccent);
  return {
    templateId: template?.id || 'executive_noir',
    primaryBg,
    primarySurface,
    primaryBorder,
    accent,
    highlight,
    onAccent: pickContrastingForeground(accent),
    onHighlight: pickContrastingForeground(highlight),
    profit: sanitizeHexColor(brandTheme?.profitColor, '#22C55E'),
    profitBg: sanitizeHexColor(brandTheme?.profitBg, '#052E16'),
    loss: sanitizeHexColor(brandTheme?.lossColor, '#EF4444'),
    lossBg: sanitizeHexColor(brandTheme?.lossBg, '#450A0A'),
    textPrimary: sanitizeHexColor(brandTheme?.neutralText, '#FFFDF7'),
    textMuted: sanitizeHexColor(brandTheme?.mutedText, '#CBD5E1'),
    frameMode: template?.frameMode || 'full_bleed',
    captionStyle: template?.captionStyle || 'cinema_shadow',
    headerStyle: template?.headerStyle || 'editorial_minimal',
  };
}

function buildFontFacesCss(): string {
  return `
@font-face {
  font-family: 'Noto Sans Devanagari';
  src: url('./fonts/NotoSansDevanagari-Regular.ttf') format('truetype');
  font-weight: 400 500;
  font-style: normal;
  font-display: block;
}
@font-face {
  font-family: 'Noto Sans Devanagari';
  src: url('./fonts/NotoSansDevanagari-Bold.ttf') format('truetype');
  font-weight: 600 900;
  font-style: normal;
  font-display: block;
}
@font-face {
  font-family: 'Noto Serif Devanagari';
  src: url('./fonts/NotoSerifDevanagari-Regular.ttf') format('truetype');
  font-weight: 400 500;
  font-style: normal;
  font-display: block;
}
@font-face {
  font-family: 'Noto Serif Devanagari';
  src: url('./fonts/NotoSerifDevanagari-Bold.ttf') format('truetype');
  font-weight: 600 900;
  font-style: normal;
  font-display: block;
}`;
}

function wrapCompositionDocument(params: {
  compositionId: string;
  width: number;
  height: number;
  durationSec: number;
  transparent: boolean;
  tokens: HyperframesTemplateTokens;
  css: string;
  bodyHtml: string;
  scriptJs: string;
}): string {
  const dur = clampDuration(params.durationSec, 0.4, 300);
  const bgCss = params.transparent ? 'transparent' : params.tokens.primaryBg;
  const scale = computeCompositionScale(params.width, params.height);
  return `<!DOCTYPE html>
<html lang="hi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=${params.width}, height=${params.height}, initial-scale=1.0" />
<title>${escapeHtml(params.compositionId)}</title>
<style>
${buildFontFacesCss()}
:root {
  --hf-scale: ${scale};
  --hf-bg: ${params.tokens.primaryBg};
  --hf-bg-72: ${hexToRgba(params.tokens.primaryBg, 0.72)};
  --hf-bg-80: ${hexToRgba(params.tokens.primaryBg, 0.80)};
  --hf-bg-86: ${hexToRgba(params.tokens.primaryBg, 0.86)};
  --hf-bg-90: ${hexToRgba(params.tokens.primaryBg, 0.90)};
  --hf-bg-92: ${hexToRgba(params.tokens.primaryBg, 0.92)};
  --hf-bg-94: ${hexToRgba(params.tokens.primaryBg, 0.94)};
  --hf-bg-96: ${hexToRgba(params.tokens.primaryBg, 0.96)};
  --hf-bg-98: ${hexToRgba(params.tokens.primaryBg, 0.98)};
  --hf-surface: ${params.tokens.primarySurface};
  --hf-surface-72: ${hexToRgba(params.tokens.primarySurface, 0.72)};
  --hf-surface-90: ${hexToRgba(params.tokens.primarySurface, 0.90)};
  --hf-surface-92: ${hexToRgba(params.tokens.primarySurface, 0.92)};
  --hf-surface-96: ${hexToRgba(params.tokens.primarySurface, 0.96)};
  --hf-surface-97: ${hexToRgba(params.tokens.primarySurface, 0.97)};
  --hf-border: ${params.tokens.primaryBorder};
  --hf-accent: ${params.tokens.accent};
  --hf-accent-08: ${hexToRgba(params.tokens.accent, 0.08)};
  --hf-accent-10: ${hexToRgba(params.tokens.accent, 0.10)};
  --hf-accent-12: ${hexToRgba(params.tokens.accent, 0.12)};
  --hf-accent-14: ${hexToRgba(params.tokens.accent, 0.14)};
  --hf-accent-18: ${hexToRgba(params.tokens.accent, 0.18)};
  --hf-accent-22: ${hexToRgba(params.tokens.accent, 0.22)};
  --hf-accent-24: ${hexToRgba(params.tokens.accent, 0.24)};
  --hf-accent-28: ${hexToRgba(params.tokens.accent, 0.28)};
  --hf-accent-35: ${hexToRgba(params.tokens.accent, 0.35)};
  --hf-accent-38: ${hexToRgba(params.tokens.accent, 0.38)};
  --hf-accent-40: ${hexToRgba(params.tokens.accent, 0.40)};
  --hf-accent-42: ${hexToRgba(params.tokens.accent, 0.42)};
  --hf-accent-45: ${hexToRgba(params.tokens.accent, 0.45)};
  --hf-accent-55: ${hexToRgba(params.tokens.accent, 0.55)};
  --hf-highlight: ${params.tokens.highlight};
  --hf-highlight-42: ${hexToRgba(params.tokens.highlight, 0.42)};
  --hf-on-accent: ${params.tokens.onAccent};
  --hf-on-highlight: ${params.tokens.onHighlight};
  --hf-profit: ${params.tokens.profit};
  --hf-profit-bg: ${params.tokens.profitBg};
  --hf-profit-90: ${hexToRgba(params.tokens.profitBg, 0.90, '#052E16')};
  --hf-loss: ${params.tokens.loss};
  --hf-loss-bg: ${params.tokens.lossBg};
  --hf-loss-90: ${hexToRgba(params.tokens.lossBg, 0.90, '#450A0A')};
  --hf-text: ${params.tokens.textPrimary};
  --hf-muted: ${params.tokens.textMuted};
  --hf-sans: 'Noto Sans Devanagari', system-ui, -apple-system, sans-serif;
  --hf-serif: 'Noto Serif Devanagari', Georgia, serif;
}
*, *::before, *::after {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}
html, body {
  width: ${params.width}px;
  height: ${params.height}px;
  overflow: hidden;
  background: ${bgCss} !important;
  font-family: var(--hf-sans);
  color: var(--hf-text);
  -webkit-font-smoothing: antialiased;
  text-rendering: geometricPrecision;
  font-variant-numeric: tabular-nums;
  line-height: 1.32;
}
#hf-root {
  position: relative;
  width: ${params.width}px;
  height: ${params.height}px;
  overflow: hidden;
  background: ${bgCss};
}
${params.css}
</style>
<script src="./gsap.min.js"></script>
</head>
<body>
<div id="hf-root" data-root="true" data-composition-id="${escapeHtml(params.compositionId)}" data-start="0" data-duration="${dur}" data-width="${params.width}" data-height="${params.height}">
${params.bodyHtml}
</div>
<script>
(function() {
  window.__timelines = window.__timelines || {};
  var compId = ${safeJsonForScript(params.compositionId)};
  var duration = ${dur};
  var tl = gsap.timeline({ paused: true });
  ${params.scriptJs}
  if (tl.duration() < duration) {
    tl.to({}, { duration: 0.001 }, duration - 0.001);
  }
  window.__timelines[compId] = tl;
})();
</script>
</body>
</html>`;
}

function sentimentColor(s: FinancialValueSentiment, tokens: HyperframesTemplateTokens): string {
  if (s === 'profit') return tokens.profit;
  if (s === 'loss') return tokens.loss;
  return tokens.accent;
}

function sentimentBg(s: FinancialValueSentiment, _tokens: HyperframesTemplateTokens): string {
  if (s === 'profit') return 'var(--hf-profit-90)';
  if (s === 'loss') return 'var(--hf-loss-90)';
  return 'var(--hf-surface-90)';
}

function formatCompactNumber(val: number): string {
  const abs = Math.abs(val);
  if (Number.isInteger(val)) return val.toLocaleString('en-IN');
  return abs >= 100 ? Math.round(val).toLocaleString('en-IN') : val.toFixed(1);
}

// ---------------------------------------------------------------------------
// TIER 1: Animated Data Graphic (bar_compare / line_chart / leverage_math / timeline_callout)
// ---------------------------------------------------------------------------
export interface OverlayRectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function stripChapterTimestampPrefix(rawLabel: string | undefined): string {
  return String(rawLabel ?? '')
    .replace(/^\s*\d{1,2}:\d{2}(?::\d{2})?\s*[-–—·•:]?\s*/u, '')
    .replace(/^(?:act|chapter|part|scene|अध्याय|भाग)\s*\d+\s*[·•:\-–—]\s*/iu, '')
    .trim();
}

/**
 * Matches getMbFramedPhotoWindow in mb_visual_service.ts pixel-for-pixel so
 * HyperFrames overlays and QA collision checks share the exact same safe rect.
 */
export function getFramedOverlayWindow(
  frameMode: string | undefined,
  width: number,
  height: number
): OverlayRectBox | null {
  const isLandscape = width > height;
  if (frameMode === 'split_frame_left' || frameMode === 'split_frame_right') {
    const w = Math.round(width * (isLandscape ? 0.56 : 0.84)) & ~1;
    const h = Math.round(height * (isLandscape ? 0.585 : 0.52)) & ~1;
    const y = Math.round(height * (isLandscape ? 0.180 : 0.18));
    const x = isLandscape
      ? frameMode === 'split_frame_left'
        ? Math.round(width * 0.044)
        : width - w - Math.round(width * 0.044)
      : Math.round((width - w) / 2);
    return { x, y, w, h };
  }
  if (frameMode === 'polaroid_archive') {
    const frameW = Math.round(width * (isLandscape ? 0.58 : 0.86));
    const frameH = Math.round(height * (isLandscape ? 0.592 : 0.60));
    const frameX = Math.round((width - frameW) / 2);
    const frameY = Math.round(height * (isLandscape ? 0.172 : 0.15));
    const padSide = Math.round(Math.min(width, height) * 0.020);
    const padBot = Math.round(Math.min(width, height) * 0.044);
    const w = (frameW - padSide * 2) & ~1;
    const h = (frameH - padSide - padBot) & ~1;
    return {
      x: frameX + padSide,
      y: frameY + padSide,
      w,
      h,
    };
  }
  return null;
}

export function computeDataGraphicLayoutBox(
  width: number,
  height: number,
  position: 'top_right' | 'top_left' | 'bottom_right' | 'top_center',
  frameMode?: string
): OverlayRectBox {
  const isLandscape = width >= height;
  const win = isLandscape ? getFramedOverlayWindow(frameMode, width, height) : null;
  if (win) {
    const padX = Math.round(win.w * 0.030);
    const padTop = Math.round(win.h * 0.042);
    const cardW = Math.round(win.w * 0.68);
    const cardX =
      position === 'top_left'
        ? win.x + padX
        : position === 'top_center'
          ? win.x + Math.round((win.w - cardW) / 2)
          : win.x + win.w - padX - cardW;
    const cardY =
      position === 'bottom_right'
        ? win.y + Math.round(win.h * 0.24)
        : win.y + padTop;
    const cardH = Math.round(win.h * 0.56);
    return { x: cardX, y: cardY, w: cardW, h: cardH };
  }
  const padX = Math.round(width * (isLandscape ? 0.042 : 0.052));
  const cardW = Math.round(width * (isLandscape ? 0.39 : 0.89));
  const cardX = isLandscape
    ? position === 'top_left'
      ? padX
      : position === 'top_center'
        ? Math.round((width - cardW) / 2)
        : width - padX - cardW
    : Math.round((width - cardW) / 2);
  const cardY = isLandscape
    ? position === 'bottom_right'
      ? Math.round(height * 0.38)
      : Math.round(height * 0.165)
    : Math.round(height * 0.14);
  const cardH = Math.round(height * (isLandscape ? 0.36 : 0.30));
  return { x: cardX, y: cardY, w: cardW, h: cardH };
}

export function computeNumberPopLayoutBox(
  width: number,
  height: number,
  position: 'top_left' | 'top_right',
  frameMode?: string
): OverlayRectBox {
  const isLandscape = width >= height;
  const win = isLandscape ? getFramedOverlayWindow(frameMode, width, height) : null;
  if (win) {
    const padX = Math.round(win.w * 0.030);
    const padTop = Math.round(win.h * 0.042);
    const cardW = Math.min(Math.round(width * 0.26), Math.round(win.w * 0.44));
    const cardX = position === 'top_left' ? win.x + padX : win.x + win.w - padX - cardW;
    const cardY = win.y + padTop;
    const cardH = Math.round(win.h * 0.30);
    return { x: cardX, y: cardY, w: cardW, h: cardH };
  }
  const cardW = Math.round(width * (isLandscape ? 0.26 : 0.64));
  const marginX = Math.round(width * 0.042);
  const cardX = position === 'top_left' ? marginX : width - marginX - cardW;
  const cardY = Math.round(height * (isLandscape ? 0.16 : 0.15));
  const cardH = Math.round(height * (isLandscape ? 0.18 : 0.13));
  return { x: cardX, y: cardY, w: cardW, h: cardH };
}

/**
 * Computes the exact bounding box of rendered caption pills in `mb_visual_service.ts`
 * (`renderMbCaptionBeatPng`) so layout positioning and template certification share
 * a single source of truth across 16:9, 9:16, frame modes, and caption styles.
 */
export function computeCaptionBeatLayoutBox(params: {
  width: number;
  height: number;
  frameMode?: string;
  captionStyle?: string;
  isHook?: boolean;
  hasSub?: boolean;
  lineCount?: number;
}): OverlayRectBox {
  const { width, height } = params;
  const isLandscape = width > height;
  const isLetterbox = params.frameMode === 'letterbox_239';
  const captionStyle = params.captionStyle || 'frosted_pill';
  const showSub = params.hasSub !== false;
  const isHook = Boolean(params.isHook);
  const lineCount = Math.max(1, Math.min(isLandscape ? 2 : 3, params.lineCount ?? (isLandscape ? 2 : 3)));

  const baseFontScale =
    captionStyle === 'minimal_lower'
      ? isLandscape ? (isHook ? 0.036 : 0.033) : 0.043
      : captionStyle === 'cinema_shadow'
        ? isLandscape ? (isHook ? 0.048 : 0.043) : 0.052
        : isLandscape ? (isHook ? 0.045 : 0.040) : isHook ? (lineCount >= 3 ? 0.051 : 0.055) : 0.048;

  const fontSize = Math.round((isLandscape ? height : width) * baseFontScale);
  const lineHeight = Math.round(fontSize * 1.28);
  const subFontSize = Math.round(fontSize * 0.56);
  const subLineGap = showSub ? Math.round(subFontSize * 0.24) : 0;
  const subLineH = showSub ? Math.round(subFontSize * 1.42) + subLineGap : 0;

  const centerYRatio =
    captionStyle === 'minimal_lower'
      ? isLandscape ? (isLetterbox ? 0.822 : 0.895) : 0.76
      : isLandscape
        ? isLetterbox
          ? showSub ? 0.782 : 0.798
          : showSub ? 0.830 : 0.848
        : 0.725;
  const captionCenterY = Math.round(height * centerYRatio);
  const blockH = lineCount * lineHeight + subLineH;
  const padTop = Math.round(fontSize * 0.42);
  const padBot = Math.round(fontSize * (showSub ? 0.44 : 0.34));
  const pillW = Math.round(width * (isLandscape ? 0.88 : 0.90));
  const pillH = Math.round(blockH + padTop + padBot);
  const pillX = Math.round(width * 0.50 - pillW / 2);
  const pillY = Math.round(captionCenterY - blockH / 2 - padTop);
  return { x: pillX, y: pillY, w: pillW, h: pillH };
}

export function computeLowerThirdLayoutBox(
  width: number,
  height: number,
  frameMode?: string,
  captionStyle?: string
): OverlayRectBox & { bottom: number } {
  const isLandscape = width >= height;
  const win = isLandscape ? getFramedOverlayWindow(frameMode, width, height) : null;
  const minCaptionGap = Math.max(10, Math.round(height * 0.014));
  // Compute worst-case rendered caption top across standard & hook beats so lower-third never collides
  const stylesToGuard = captionStyle ? [captionStyle] : ['frosted_pill', 'cinema_shadow'];
  let worstCapTop = height;
  for (const st of stylesToGuard) {
    const stdBox = computeCaptionBeatLayoutBox({
      width,
      height,
      frameMode,
      captionStyle: st,
      isHook: false,
      hasSub: true,
      lineCount: isLandscape ? 2 : 3,
    });
    const hookBox = computeCaptionBeatLayoutBox({
      width,
      height,
      frameMode,
      captionStyle: st,
      isHook: true,
      hasSub: true,
      lineCount: isLandscape ? 2 : 3,
    });
    worstCapTop = Math.min(worstCapTop, stdBox.y, hookBox.y);
  }
  const maxAllowedBottomY = worstCapTop - minCaptionGap;

  if (win) {
    const padX = Math.round(win.w * 0.030);
    const padBot = Math.round(win.h * 0.045);
    const w = Math.min(Math.round(width * 0.50), win.w - padX * 2);
    const x = win.x + padX;
    const h = Math.round(Math.min(height * 0.145, win.h * 0.28));
    const defaultY = win.y + win.h - padBot - h;
    const y = Math.max(win.y + 6, Math.min(defaultY, maxAllowedBottomY - h));
    const bottom = height - (y + h);
    return { x, y, w, h, bottom };
  }
  const left = Math.round(width * 0.045);
  const w = Math.round(width * (isLandscape ? 0.56 : 0.88));
  const h = Math.round(height * (isLandscape ? 0.14 : 0.115));
  const defaultBottom = Math.round(height * (isLandscape ? 0.21 : 0.25));
  const defaultY = Math.max(0, height - defaultBottom - h);
  const y = Math.max(Math.round(height * 0.12), Math.min(defaultY, maxAllowedBottomY - h));
  const bottom = height - (y + h);
  return { x: left, y, w, h, bottom };
}

export function computeBoldTextCardLayoutBox(
  width: number,
  height: number,
  frameMode?: string
): OverlayRectBox {
  const isLandscape = width >= height;
  const win = isLandscape ? getFramedOverlayWindow(frameMode, width, height) : null;
  if (win) {
    const w = Math.round(win.w * 0.86);
    const h = Math.round(win.h * 0.50);
    // Keep lifted cleanly above bottom caption corridor
    const topBias = Math.min(Math.round((win.h - h) * 0.36), Math.max(0, Math.round(height * 0.68) - win.y - h));
    return {
      x: win.x + Math.round((win.w - w) / 2),
      y: win.y + Math.max(0, topBias),
      w,
      h,
    };
  }
  const w = Math.round(width * (isLandscape ? 0.62 : 0.86));
  const h = Math.round(height * (isLandscape ? 0.25 : 0.22));
  // Anchor above lower caption zone (0.72 * height on landscape)
  const y = Math.round(height * (isLandscape ? 0.34 : 0.32));
  return {
    x: Math.round((width - w) / 2),
    y,
    w,
    h,
  };
}

export function computeIconCalloutLayoutBox(
  width: number,
  height: number,
  frameMode?: string
): OverlayRectBox {
  const isLandscape = width >= height;
  const win = isLandscape ? getFramedOverlayWindow(frameMode, width, height) : null;
  if (win) {
    const w = Math.min(Math.round(width * 0.44), Math.round(win.w * 0.86));
    const h = Math.round(win.h * 0.34);
    return {
      x: win.x + Math.round((win.w - w) / 2),
      y: win.y + Math.round(win.h * 0.14),
      w,
      h,
    };
  }
  const w = Math.round(width * (isLandscape ? 0.44 : 0.86));
  const h = Math.round(height * (isLandscape ? 0.20 : 0.16));
  return {
    x: Math.round(width * 0.05),
    y: Math.round(height * (isLandscape ? 0.26 : 0.24)),
    w,
    h,
  };
}

export function computeSplitComparisonLayoutBox(
  width: number,
  height: number,
  frameMode?: string
): OverlayRectBox {
  const isLandscape = width >= height;
  const win = isLandscape ? getFramedOverlayWindow(frameMode, width, height) : null;
  if (win) {
    const padX = Math.round(win.w * 0.032);
    const w = win.w - padX * 2;
    const h = Math.round(win.h * 0.84);
    return {
      x: win.x + padX,
      y: win.y + Math.round(win.h * 0.07),
      w,
      h,
    };
  }
  const w = Math.round(width * (isLandscape ? 0.78 : 0.90));
  const h = Math.round(height * (isLandscape ? 0.50 : 0.48));
  return {
    x: Math.round((width - w) / 2),
    y: Math.round(height * (isLandscape ? 0.24 : 0.26)),
    w,
    h,
  };
}

export interface CompactCanvasBox {
  canvasW: number;
  canvasH: number;
  overlayX: number;
  overlayY: number;
  innerX: number;
  innerY: number;
}

export function computeDataGraphicCompactCanvas(
  width: number,
  height: number,
  position: 'top_right' | 'top_left' | 'bottom_right',
  frameMode?: string
): CompactCanvasBox {
  const isLandscape = width >= height;
  const box = computeDataGraphicLayoutBox(width, height, position, frameMode);
  const win = isLandscape ? getFramedOverlayWindow(frameMode, width, height) : null;
  const marginL = win ? Math.min(24, Math.max(8, box.x - win.x)) : 48;
  const marginR = win ? Math.min(24, Math.max(8, win.x + win.w - (box.x + box.w))) : 48;
  const marginT = win ? Math.min(18, Math.max(6, box.y - win.y)) : 32;
  const maxH = win
    ? Math.max(box.h, win.y + win.h - (box.y - marginT))
    : Math.round(height * (isLandscape ? 0.58 : 0.48));
  const overlayX = Math.max(0, box.x - marginL);
  const overlayY = Math.max(0, box.y - marginT);
  const canvasW = Math.min(width - overlayX, box.w + (box.x - overlayX) + marginR);
  const canvasH = Math.min(height - overlayY, maxH);
  return {
    canvasW,
    canvasH,
    overlayX,
    overlayY,
    innerX: box.x - overlayX,
    innerY: box.y - overlayY,
  };
}

export function computeNumberPopCompactCanvas(
  width: number,
  height: number,
  position: 'top_left' | 'top_right',
  frameMode?: string
): CompactCanvasBox {
  const isLandscape = width >= height;
  const box = computeNumberPopLayoutBox(width, height, position, frameMode);
  const win = isLandscape ? getFramedOverlayWindow(frameMode, width, height) : null;
  const padSide = win ? Math.min(20, Math.max(8, box.x - win.x)) : 36;
  const padTop = win ? Math.min(16, Math.max(6, box.y - win.y)) : 32;
  const overlayX = Math.max(0, box.x - padSide);
  const overlayY = Math.max(0, box.y - padTop);
  const maxRightW = win ? Math.max(box.w, win.x + win.w - overlayX) : width - overlayX;
  const canvasW = Math.min(width - overlayX, maxRightW, box.w + (box.x - overlayX) + padSide);
  const canvasH = Math.min(
    height - overlayY,
    win ? Math.min(Math.round(win.h * 0.48), win.y + win.h - overlayY) : Math.round(height * (isLandscape ? 0.25 : 0.18))
  );
  return {
    canvasW,
    canvasH,
    overlayX,
    overlayY,
    innerX: box.x - overlayX,
    innerY: box.y - overlayY,
  };
}

export function computeLowerThirdCompactCanvas(
  width: number,
  height: number,
  frameMode?: string
): CompactCanvasBox {
  const isLandscape = width >= height;
  const box = computeLowerThirdLayoutBox(width, height, frameMode);
  const win = isLandscape ? getFramedOverlayWindow(frameMode, width, height) : null;
  const left = box.x;
  const bottom = box.bottom;
  const maxCardW = box.w;
  const canvasH = win
    ? Math.min(win.h, Math.round(win.h * 0.42))
    : Math.round(height * (isLandscape ? 0.24 : 0.20));
  const padL = win ? Math.min(20, Math.max(6, left - win.x)) : Math.min(left, 56);
  const padR = win ? Math.min(20, Math.max(6, win.x + win.w - (left + maxCardW))) : 40;
  const padB = win ? Math.min(16, Math.max(6, win.y + win.h - (height - bottom))) : Math.min(bottom, 32);
  const overlayX = Math.max(0, left - padL);
  const overlayY = Math.max(0, height - bottom + padB - canvasH);
  const canvasW = Math.min(width - overlayX, maxCardW + (left - overlayX) + padR);
  return {
    canvasW,
    canvasH,
    overlayX,
    overlayY,
    innerX: left - overlayX,
    innerY: height - bottom - overlayY,
  };
}

export function buildDataGraphicCompositionHtml(params: {
  dataGraphic: MBDataGraphicOverlay;
  template?: DocRenderTemplate | null;
  brandTheme?: SignatureBrandThemeConfig | null;
  position: 'top_right' | 'top_left' | 'bottom_right';
  durationSec: number;
  width: number;
  height: number;
  holdAtEnd?: boolean;
  compactBox?: CompactCanvasBox;
}): string {
  const { dataGraphic, width, height, position, holdAtEnd, compactBox } = params;
  const dur = clampDuration(params.durationSec, 1.1, 15);
  const tokens = buildTemplateTokens(params.template, params.brandTheme);
  const isLandscape = width >= height;
  const dgBox = computeDataGraphicLayoutBox(width, height, position, tokens.frameMode);
  const cardW = dgBox.w;
  const fullCardX = dgBox.x;
  const fullCardY = dgBox.y;
  const outCanvasW = compactBox ? compactBox.canvasW : width;
  const outCanvasH = compactBox ? compactBox.canvasH : height;
  const cardX = compactBox ? compactBox.innerX : fullCardX;
  const cardY = compactBox ? compactBox.innerY : fullCardY;
  const cardPad = Math.round(cardW * (isLandscape && cardW < width * 0.39 ? 0.044 : 0.052));
  const titleSize = Math.max(17, Math.round(cardW * 0.040));
  const subSize = Math.max(12, Math.round(cardW * 0.025));
  const labelSize = Math.max(12, Math.round(cardW * 0.026));
  const valSize = Math.max(13, Math.round(cardW * 0.028));
  const points = (dataGraphic.dataPoints || []).slice(0, 6);
  const maxVal = Math.max(1, ...points.map((p) => Math.abs(Number(p.value) || 0)));
  const unit = dataGraphic.unit ? ` ${dataGraphic.unit.trim()}` : '';
  const type = dataGraphic.type || 'bar_compare';
  const exitStart = Math.max(0.8, dur - 0.30).toFixed(3);

  const badgeLabel =
    type === 'line_chart'
      ? 'TREND ANALYSIS'
      : type === 'leverage_math'
        ? 'LEVERAGE MATH'
        : type === 'timeline_callout'
          ? 'TIMELINE'
          : 'DATA COMPARISON';

  let chartHtml = '';
  let chartScript = '';

  if (type === 'line_chart' && points.length >= 2) {
    const svgW = Math.round(cardW - cardPad * 2);
    const svgH = Math.round(height * (isLandscape ? 0.185 : 0.14));
    const padL = 16;
    const padR = 16;
    const padT = 28;
    const padB = 34;
    const plotW = Math.max(40, svgW - padL - padR);
    const plotH = Math.max(40, svgH - padT - padB);
    const coords = points.map((p, idx) => {
      const v = Number(p.value) || 0;
      const x = padL + (plotW * idx) / Math.max(1, points.length - 1);
      const y = padT + plotH - (Math.max(0, v) / maxVal) * plotH;
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), label: p.label, val: v };
    });
    const lineD = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
    const areaD = `${lineD} L ${coords[coords.length - 1].x} ${padT + plotH} L ${coords[0].x} ${padT + plotH} Z`;
    const gridLines = [0, 0.33, 0.66, 1]
      .map((f) => {
        const y = (padT + plotH * f).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${svgW - padR}" y2="${y}" stroke="rgba(255,255,255,0.10)" stroke-dasharray="4 4" stroke-width="1"/>`;
      })
      .join('');
    const dots = coords
      .map(
        (c, idx) => `
      <g class="dg-dot" data-idx="${idx}">
        <circle cx="${c.x}" cy="${c.y}" r="8" fill="${tokens.accent}" opacity="0.22"/>
        <circle cx="${c.x}" cy="${c.y}" r="4.5" fill="${tokens.accent}" stroke="${tokens.primaryBg}" stroke-width="2"/>
        <text x="${c.x}" y="${Math.max(14, c.y - 12)}" text-anchor="middle" fill="${tokens.textPrimary}" font-size="${Math.max(12, valSize - 3)}" font-weight="700">${escapeHtml(formatCompactNumber(c.val))}</text>
        <text x="${c.x}" y="${svgH - 8}" text-anchor="middle" fill="${tokens.textMuted}" font-size="${Math.max(11, labelSize - 4)}" font-weight="600">${escapeHtml(c.label)}</text>
      </g>`
      )
      .join('');
    chartHtml = `
      <div class="dg-line-wrap">
        <svg viewBox="0 0 ${svgW} ${svgH}" width="100%" height="${svgH}" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="dgAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${tokens.accent}" stop-opacity="0.38"/>
              <stop offset="100%" stop-color="${tokens.accent}" stop-opacity="0.02"/>
            </linearGradient>
          </defs>
          ${gridLines}
          <path class="dg-area" d="${areaD}" fill="url(#dgAreaGrad)" opacity="0"/>
          <path class="dg-line" d="${lineD}" fill="none" stroke="${tokens.accent}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
          ${dots}
        </svg>
      </div>`;
    chartScript = `
      var lineEl = document.querySelector('.dg-line');
      if (lineEl && lineEl.getTotalLength) {
        var len = lineEl.getTotalLength();
        gsap.set(lineEl, { strokeDasharray: len, strokeDashoffset: len });
        tl.to(lineEl, { strokeDashoffset: 0, duration: 0.95, ease: 'power2.out' }, 0.25);
      }
      tl.to('.dg-area', { opacity: 1, duration: 0.55, ease: 'power1.out' }, 0.55);
      tl.fromTo('.dg-dot', { opacity: 0, scale: 0.5, transformOrigin: 'center center' }, { opacity: 1, scale: 1, duration: 0.32, stagger: 0.12, ease: 'back.out(1.7)' }, 0.42);
    `;
  } else if (type === 'timeline_callout') {
    const items = points
      .map(
        (p, idx) => `
      <div class="dg-tl-row" data-idx="${idx}">
        <div class="dg-tl-rail">
          <div class="dg-tl-dot"></div>
          ${idx < points.length - 1 ? '<div class="dg-tl-line"></div>' : ''}
        </div>
        <div class="dg-tl-content">
          <div class="dg-tl-label">${escapeHtml(p.label)}</div>
          <div class="dg-tl-val" data-target="${Number(p.value) || 0}" data-unit="${escapeHtml(unit)}">0${escapeHtml(unit)}</div>
        </div>
      </div>`
      )
      .join('');
    chartHtml = `<div class="dg-tl">${items}</div>`;
    chartScript = `
      tl.fromTo('.dg-tl-row', { opacity: 0, x: -18 }, { opacity: 1, x: 0, duration: 0.36, stagger: 0.14, ease: 'power3.out' }, 0.26);
      tl.fromTo('.dg-tl-dot', { scale: 0 }, { scale: 1, duration: 0.28, stagger: 0.14, ease: 'back.out(2)' }, 0.24);
      document.querySelectorAll('.dg-tl-val').forEach(function(el, i) {
        var target = Number(el.getAttribute('data-target')) || 0;
        var u = el.getAttribute('data-unit') || '';
        var obj = { v: 0 };
        tl.to(obj, {
          v: target,
          duration: 0.65,
          ease: 'power2.out',
          onUpdate: function() {
            el.textContent = (Number.isInteger(target) ? Math.round(obj.v).toLocaleString('en-IN') : obj.v.toFixed(1)) + u;
          }
        }, 0.28 + i * 0.14);
      });
    `;
  } else {
    const BAR_LOSS_RE = /(लागत|खर्च|ख़र्च|टैक्स|कर्ज़|कर्ज|ब्याज|किराया|नुकसान|घाटा|हानि|गिरावट|loss|cost|expense|tax|debt|fee|rent|emi|burn)/i;
    const BAR_PROFIT_RE = /(मुनाफा|मुनाफ़ा|लाभ|बचत|फायदा|फ़ायदा|कमाई|बिक्री|राजस्व|आय|revenue|profit|gain|saving|income|margin|growth|return)/i;
    const rows = points
      .map((p, idx) => {
        const val = Number(p.value) || 0;
        const pct = Math.max(4, Math.min(100, (Math.abs(val) / maxVal) * 100));
        const lbl = String(p.label || '');
        const isLast = idx === points.length - 1;
        const barColor =
          val < 0 || BAR_LOSS_RE.test(lbl)
            ? tokens.loss
            : BAR_PROFIT_RE.test(lbl)
              ? isLast && points.length >= 2
                ? tokens.accent
                : tokens.profit
              : idx === 0 && type === 'leverage_math'
                ? '#60A5FA'
                : isLast
                  ? tokens.accent
                  : tokens.profit;
        return `
        <div class="dg-bar-row">
          <div class="dg-bar-head">
            <span class="dg-bar-label">${escapeHtml(p.label)}</span>
            <span class="dg-bar-val" data-target="${val}" data-unit="${escapeHtml(unit)}" style="color:${barColor}">0${escapeHtml(unit)}</span>
          </div>
          <div class="dg-bar-track">
            <div class="dg-bar-fill" style="width:${pct.toFixed(2)}%; background: linear-gradient(90deg, ${barColor}CC, ${barColor});"></div>
          </div>
        </div>`;
      })
      .join('');
    chartHtml = `<div class="dg-bars">${rows}</div>`;
    chartScript = `
      tl.fromTo('.dg-bar-row', { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.30, stagger: 0.11, ease: 'power2.out' }, 0.22);
      tl.fromTo('.dg-bar-fill', { scaleX: 0, transformOrigin: 'left center' }, { scaleX: 1, duration: 0.72, stagger: 0.11, ease: 'power3.out' }, 0.28);
      document.querySelectorAll('.dg-bar-val').forEach(function(el, i) {
        var target = Number(el.getAttribute('data-target')) || 0;
        var u = el.getAttribute('data-unit') || '';
        var obj = { v: 0 };
        tl.to(obj, {
          v: target,
          duration: 0.72,
          ease: 'power2.out',
          onUpdate: function() {
            el.textContent = (Number.isInteger(target) ? Math.round(obj.v).toLocaleString('en-IN') : obj.v.toFixed(1)) + u;
          }
        }, 0.28 + i * 0.11);
      });
    `;
  }

  const sp = (px: number, minPx = 1) => scalePx(px, width, height, minPx);
  const css = `
.dg-card {
  position: absolute;
  left: ${cardX}px;
  top: ${cardY}px;
  width: ${cardW}px;
  padding: ${cardPad}px;
  border-radius: ${sp(18, 10)}px;
  background: linear-gradient(160deg, var(--hf-bg-94), var(--hf-surface-92));
  border: ${sp(1.5, 1)}px solid var(--hf-border);
  box-shadow: 0 ${sp(24, 10)}px ${sp(60, 20)}px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.10);
  display: flex;
  flex-direction: column;
  gap: ${Math.round(cardPad * 0.58)}px;
}
.dg-top-accent {
  position: absolute;
  top: 0; left: ${sp(18, 10)}px; right: ${sp(18, 10)}px;
  height: ${sp(3, 2)}px;
  border-radius: 0 0 ${sp(3, 2)}px ${sp(3, 2)}px;
  background: linear-gradient(90deg, var(--hf-accent), var(--hf-highlight), transparent);
}
.dg-eyebrow {
  display: flex;
  align-items: center;
  gap: ${sp(8, 4)}px;
  font-size: ${Math.max(11, Math.round(subSize * 0.85))}px;
  font-weight: 800;
  letter-spacing: 0.14em;
  color: var(--hf-accent);
  text-transform: uppercase;
}
.dg-eyebrow-dot {
  width: ${sp(8, 5)}px;
  height: ${sp(8, 5)}px;
  border-radius: 50%;
  background: var(--hf-accent);
}
.dg-title {
  font-size: ${titleSize}px;
  font-weight: 800;
  line-height: 1.28;
  color: var(--hf-text);
}
.dg-bars {
  display: flex;
  flex-direction: column;
  gap: ${Math.round(cardPad * 0.52)}px;
}
.dg-bar-row { display: flex; flex-direction: column; gap: ${sp(6, 3)}px; }
.dg-bar-head { display: flex; justify-content: space-between; align-items: baseline; gap: ${sp(12, 6)}px; }
.dg-bar-label { font-size: ${labelSize}px; font-weight: 600; color: var(--hf-text); line-height: 1.25; }
.dg-bar-val { font-size: ${valSize}px; font-weight: 800; white-space: nowrap; }
.dg-bar-track {
  width: 100%;
  height: ${Math.max(sp(10, 6), Math.round(cardW * 0.022))}px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.10);
  overflow: hidden;
}
.dg-bar-fill { height: 100%; border-radius: 999px; }
.dg-tl { display: flex; flex-direction: column; gap: ${sp(4, 2)}px; }
.dg-tl-row { display: flex; gap: ${sp(12, 6)}px; align-items: stretch; }
.dg-tl-rail { display: flex; flex-direction: column; align-items: center; width: ${sp(16, 10)}px; flex-shrink: 0; }
.dg-tl-dot { width: ${sp(11, 7)}px; height: ${sp(11, 7)}px; border-radius: 50%; background: var(--hf-accent); margin-top: ${sp(5, 3)}px; box-shadow: 0 0 ${sp(12, 6)}px var(--hf-accent); }
.dg-tl-line { flex: 1; width: ${sp(2, 1)}px; background: var(--hf-accent-35); margin: ${sp(4, 2)}px 0; min-height: ${sp(14, 8)}px; }
.dg-tl-content { display: flex; justify-content: space-between; align-items: baseline; gap: ${sp(10, 6)}px; flex: 1; padding-bottom: ${sp(10, 5)}px; }
.dg-tl-label { font-size: ${labelSize}px; color: var(--hf-text); font-weight: 600; }
.dg-tl-val { font-size: ${valSize}px; color: var(--hf-accent); font-weight: 800; white-space: nowrap; }
.dg-note {
  padding-top: ${sp(10, 6)}px;
  border-top: 1px solid rgba(255, 255, 255, 0.12);
  font-size: ${subSize}px;
  font-weight: 600;
  line-height: 1.35;
  color: var(--hf-muted);
}
`;

  const bodyHtml = `
<div class="dg-card" id="dg-card">
  <div class="dg-top-accent"></div>
  <div class="dg-eyebrow"><span class="dg-eyebrow-dot"></span><span>${escapeHtml(badgeLabel)}</span></div>
  <div class="dg-title">${escapeHtml(dataGraphic.title || '')}</div>
  ${chartHtml}
  ${dataGraphic.highlightNote ? `<div class="dg-note">${escapeHtml(dataGraphic.highlightNote)}</div>` : ''}
</div>`;

  const slideX = position === 'top_left' ? -36 : 36;
  const holdStart = Math.min(dur * 0.45, 0.85);
  const holdDur = Math.max(0, (holdAtEnd ? dur - 0.12 : dur - 0.34) - holdStart);
  const ambientTween = holdDur > 0.35
    ? `tl.to('#dg-card', { y: -3, duration: ${(holdDur * 0.5).toFixed(3)}, ease: 'sine.inOut', yoyo: true, repeat: 1 }, ${holdStart.toFixed(3)});
       tl.to('.dg-eyebrow-dot', { opacity: 0.45, scale: 0.82, duration: ${Math.max(0.35, Math.min(0.75, holdDur * 0.45)).toFixed(3)}, ease: 'sine.inOut', yoyo: true, repeat: ${Math.max(1, Math.floor(holdDur / 0.9))} }, ${holdStart.toFixed(3)});`
    : '';
  const exitTween = holdAtEnd
    ? ''
    : `tl.to('#dg-card', { opacity: 0, y: -10, scale: 0.98, duration: 0.28, ease: 'power2.in' }, ${exitStart});`;
  const scriptJs = `
    tl.fromTo('#dg-card', { opacity: 0, x: ${slideX}, y: 12, scale: 0.96 }, { opacity: 1, x: 0, y: 0, scale: 1, duration: 0.36, ease: 'power3.out' }, 0);
    tl.fromTo('.dg-top-accent', { scaleX: 0, transformOrigin: 'left center' }, { scaleX: 1, duration: 0.55, ease: 'power2.out' }, 0.08);
    ${chartScript}
    ${ambientTween}
    ${exitTween}
  `;

  return wrapCompositionDocument({
    compositionId: 'data-graphic',
    width: outCanvasW,
    height: outCanvasH,
    durationSec: dur,
    transparent: true,
    tokens,
    css,
    bodyHtml,
    scriptJs,
  });
}

// ---------------------------------------------------------------------------
// TIER 1: Split Comparison Card (Opposing dual-panel slide + VS pop)
// ---------------------------------------------------------------------------
export function buildSplitComparisonCompositionHtml(params: {
  card: SplitComparisonCardSpec;
  template?: DocRenderTemplate | null;
  brandTheme?: SignatureBrandThemeConfig | null;
  durationSec: number;
  width: number;
  height: number;
  holdAtEnd?: boolean;
}): string {
  const { card, width, height, holdAtEnd } = params;
  const dur = clampDuration(params.durationSec, 0.95, 14);
  const tokens = buildTemplateTokens(params.template, params.brandTheme);
  const isLandscape = width >= height;
  const cmpBox = computeSplitComparisonLayoutBox(width, height, tokens.frameMode);
  const safeW = cmpBox.w;
  const leftPos = cmpBox.x;
  const topPos = cmpBox.y;
  const winBox = isLandscape ? getFramedOverlayWindow(tokens.frameMode, width, height) : null;
  const leftCol = sentimentColor(card.left.sentiment, tokens);
  const rightCol = sentimentColor(card.right.sentiment, tokens);
  const leftBg = sentimentBg(card.left.sentiment, tokens);
  const rightBg = sentimentBg(card.right.sentiment, tokens);
  const exitStart = Math.max(0.7, dur - 0.28).toFixed(3);
  const titleSize = Math.max(22, Math.round(safeW * 0.032));
  const sideLabelSize = Math.max(16, Math.round(safeW * 0.022));
  const sideValSize = Math.max(28, Math.round(safeW * 0.048));

  const sp = (px: number, minPx = 1) => scalePx(px, width, height, minPx);
  const css = `
.cmp-wrap {
  position: absolute;
  left: ${leftPos}px;
  top: ${topPos}px;
  width: ${safeW}px;
  display: flex;
  flex-direction: column;
  gap: ${sp(18, 10)}px;
}
.cmp-head {
  text-align: center;
  padding: ${sp(12, 7)}px ${sp(24, 12)}px;
  border-radius: ${sp(14, 8)}px;
  background: var(--hf-bg-92);
  border: ${sp(1.5, 1)}px solid var(--hf-border);
  box-shadow: 0 ${sp(14, 8)}px ${sp(36, 16)}px rgba(0, 0, 0, 0.45);
}
.cmp-title {
  font-size: ${titleSize}px;
  font-weight: 800;
  color: var(--hf-text);
  line-height: 1.25;
}
.cmp-grid {
  position: relative;
  display: grid;
  grid-template-columns: ${isLandscape ? '1fr 1fr' : '1fr'};
  gap: ${isLandscape ? sp(22, 10) : sp(16, 8)}px;
  align-items: stretch;
}
.cmp-panel {
  border-radius: ${sp(20, 10)}px;
  padding: ${Math.round(safeW * (isLandscape ? 0.038 : 0.06))}px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: ${sp(14, 7)}px;
  box-shadow: 0 ${sp(24, 10)}px ${sp(60, 20)}px rgba(0, 0, 0, 0.52);
  min-height: ${Math.round(winBox ? winBox.h * 0.42 : height * (isLandscape ? 0.25 : 0.14))}px;
}
.cmp-left {
  background: ${leftBg};
  border: ${sp(2, 1)}px solid ${leftCol};
}
.cmp-right {
  background: ${rightBg};
  border: ${sp(2, 1)}px solid ${rightCol};
}
.cmp-label {
  font-size: ${sideLabelSize}px;
  font-weight: 700;
  color: var(--hf-muted);
  line-height: 1.3;
}
.cmp-value {
  font-size: ${sideValSize}px;
  font-weight: 900;
  line-height: 1.1;
  word-break: break-word;
}
.cmp-bar {
  width: 56%;
  height: ${sp(5, 3)}px;
  border-radius: 999px;
  opacity: 0.9;
}
.cmp-vs {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: ${Math.max(sp(46, 30), Math.round(safeW * 0.056))}px;
  height: ${Math.max(sp(46, 30), Math.round(safeW * 0.056))}px;
  border-radius: 50%;
  background: var(--hf-bg);
  border: ${sp(2.5, 1.5)}px solid var(--hf-accent);
  color: var(--hf-accent);
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 900;
  font-size: ${Math.max(sp(15, 11), Math.round(safeW * 0.019))}px;
  letter-spacing: 0.06em;
  box-shadow: 0 ${sp(12, 6)}px ${sp(30, 14)}px rgba(0, 0, 0, 0.65);
  z-index: 4;
}
.cmp-footer {
  text-align: center;
  font-size: ${Math.max(sp(14, 11), Math.round(safeW * 0.018))}px;
  font-weight: 700;
  color: var(--hf-highlight);
  padding: ${sp(8, 5)}px ${sp(18, 10)}px;
  border-radius: ${sp(10, 6)}px;
  background: var(--hf-bg-86);
  align-self: center;
  border: 1px solid rgba(255, 255, 255, 0.14);
}
`;

  const bodyHtml = `
<div class="cmp-wrap">
  <div class="cmp-head"><div class="cmp-title">${escapeHtml(card.title)}</div></div>
  <div class="cmp-grid">
    <div class="cmp-panel cmp-left">
      <div class="cmp-label">${escapeHtml(card.left.label)}</div>
      <div class="cmp-value" style="color:${leftCol}">${escapeHtml(card.left.value)}</div>
      <div class="cmp-bar" style="background:${leftCol}"></div>
    </div>
    <div class="cmp-panel cmp-right">
      <div class="cmp-label">${escapeHtml(card.right.label)}</div>
      <div class="cmp-value" style="color:${rightCol}">${escapeHtml(card.right.value)}</div>
      <div class="cmp-bar" style="background:${rightCol}"></div>
    </div>
    <div class="cmp-vs">VS</div>
  </div>
  ${card.footerNote ? `<div class="cmp-footer">${escapeHtml(card.footerNote)}</div>` : ''}
</div>`;

  const scriptJs = `
    tl.fromTo('.cmp-head', { opacity: 0, y: -18 }, { opacity: 1, y: 0, duration: 0.30, ease: 'power3.out' }, 0);
    tl.fromTo('.cmp-left', { opacity: 0, x: -72 }, { opacity: 1, x: 0, duration: 0.42, ease: 'power3.out' }, 0.08);
    tl.fromTo('.cmp-right', { opacity: 0, x: 72 }, { opacity: 1, x: 0, duration: 0.42, ease: 'power3.out' }, 0.12);
    tl.fromTo('.cmp-vs', { opacity: 0, scale: 0 }, { opacity: 1, scale: 1, duration: 0.34, ease: 'back.out(2.2)' }, 0.28);
    tl.fromTo('.cmp-bar', { scaleX: 0 }, { scaleX: 1, duration: 0.45, stagger: 0.08, ease: 'power2.out' }, 0.36);
    if (document.querySelector('.cmp-footer')) {
      tl.fromTo('.cmp-footer', { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.32, ease: 'power2.out' }, 0.45);
    }
    ${holdAtEnd ? '' : `tl.to('.cmp-wrap', { opacity: 0, scale: 0.97, duration: 0.26, ease: 'power2.in' }, ${exitStart});`}
  `;

  return wrapCompositionDocument({
    compositionId: 'split-comparison',
    width,
    height,
    durationSec: dur,
    transparent: true,
    tokens,
    css,
    bodyHtml,
    scriptJs,
  });
}

// ---------------------------------------------------------------------------
// TIER 1: Full-Frame Animated Breakdown Backdrop (ledger_canvas / data_card) — OPAQUE MP4
// ---------------------------------------------------------------------------
export function buildBreakdownBackdropCompositionHtml(params: {
  label: string;
  subLabel?: string;
  assetType: 'ledger_canvas' | 'data_card';
  template?: DocRenderTemplate | null;
  brandTheme?: SignatureBrandThemeConfig | null;
  durationSec: number;
  width: number;
  height: number;
  holdAtEnd?: boolean;
}): string {
  const { width, height, assetType, label, subLabel, holdAtEnd } = params;
  const dur = clampDuration(params.durationSec, 1.0, 20);
  const tokens = buildTemplateTokens(params.template, params.brandTheme);
  const isLandscape = width >= height;
  const isCompactSplit = isLandscape && width < 900;
  const isLedger = assetType === 'ledger_canvas';
  const eyebrow = isLedger ? 'MATH LEDGER' : 'DATA BRIEF';
  const cardMaxW = isLandscape ? (isCompactSplit ? '80%' : '72%') : '88%';
  const titleSize = Math.max(
    isCompactSplit ? 20 : 24,
    Math.round((isLandscape ? height * (isCompactSplit ? 0.060 : 0.052) : width * 0.056))
  );
  const subSize = Math.max(15, Math.round(titleSize * 0.56));
  const combined = `${label || ''} ${subLabel || ''}`;
  const rawKpiMatches = [
    ...combined.matchAll(
      /(?:[₹$€£]\s*[\d,.\u0966-\u096F]+(?:\.[\d]+)?\+?(?:\s*(?:Lakh|Cr|Crore|Billion|Million|Trillion|K|M|B|लाख|करोड़|हज़ार|अरब|खरब))?|[\d.\u0966-\u096F]+%|\b\d{1,3}(?:,\d{2,3})+\b)/gi
    ),
  ]
    .map((m) => m[0].replace(/\s+/g, ' ').trim())
    .filter((v, idx, arr) => v && arr.indexOf(v) === idx);
  const kpiTokens = rawKpiMatches
    .filter((tok) => !rawKpiMatches.some((other) => other !== tok && other.length > tok.length && other.includes(tok)))
    .slice(0, 3);

  const sp = (px: number, minPx = 1) => scalePx(px, width, height, minPx);
  const gridDriftX = sp(32, 14);
  const gridDriftY = sp(24, 10);
  const gridInset = Math.max(sp(40, 24), gridDriftX + 8, gridDriftY + 8);
  const css = `
.bd-canvas {
  position: relative;
  width: 100%;
  height: 100%;
  background: radial-gradient(circle at 22% 24%, ${tokens.primarySurface}, ${tokens.primaryBg} 72%);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: ${isCompactSplit ? '4%' : '5%'};
  overflow: hidden;
  box-sizing: border-box;
}
.bd-grid {
  position: absolute;
  inset: -${gridInset}px;
  background-image:
    linear-gradient(to right, var(--hf-accent-08) 1px, transparent 1px),
    linear-gradient(to bottom, var(--hf-accent-08) 1px, transparent 1px);
  background-size: ${Math.round(Math.max(sp(48, 28), Math.min(width, height) / 14))}px ${Math.round(Math.max(sp(48, 28), Math.min(width, height) / 14))}px;
}
.bd-glow {
  position: absolute;
  width: 60%;
  height: 60%;
  border-radius: 50%;
  background: radial-gradient(circle, var(--hf-accent-14), transparent 70%);
  top: 10%;
  right: 8%;
}
.bd-frame {
  position: relative;
  z-index: 2;
  width: ${cardMaxW};
  padding: ${Math.round(Math.min(width, height) * (isCompactSplit ? 0.044 : 0.048))}px ${Math.round(Math.min(width, height) * (isCompactSplit ? 0.052 : 0.062))}px;
  border-radius: ${sp(20, 10)}px;
  background: var(--hf-bg-86);
  border: ${sp(1.5, 1)}px solid var(--hf-border);
  box-shadow: 0 ${sp(32, 14)}px ${sp(80, 28)}px rgba(0, 0, 0, 0.55);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: ${isCompactSplit ? sp(12, 8) : sp(16, 10)}px;
  box-sizing: border-box;
}
.bd-tag {
  font-size: ${Math.max(11, Math.round(height * (isCompactSplit ? 0.028 : 0.019)))}px;
  font-weight: 800;
  letter-spacing: 0.2em;
  color: var(--hf-accent);
  text-transform: uppercase;
  padding: ${sp(5, 3)}px ${sp(14, 8)}px;
  border-radius: ${sp(6, 4)}px;
  background: var(--hf-accent-12);
  border: 1px solid var(--hf-accent-40);
}
.bd-rule {
  width: ${isCompactSplit ? sp(88, 52) : sp(120, 72)}px;
  height: ${sp(4, 2)}px;
  border-radius: ${sp(2, 1)}px;
  background: linear-gradient(90deg, var(--hf-accent), var(--hf-highlight));
}
.bd-title {
  font-size: ${titleSize}px;
  font-weight: 900;
  line-height: 1.24;
  color: var(--hf-text);
  max-width: 92%;
}
.bd-sub {
  font-size: ${subSize}px;
  font-weight: 600;
  color: var(--hf-muted);
  line-height: 1.35;
  max-width: 92%;
}
.bd-kpis {
  display: flex;
  justify-content: center;
  align-items: stretch;
  gap: ${sp(14, 8)}px;
  width: 92%;
  margin-top: ${sp(4, 2)}px;
  flex-wrap: nowrap;
}
.bd-kpi-pill {
  flex: 1 1 0;
  min-width: 0;
  padding: ${isCompactSplit ? `${sp(10, 6)}px ${sp(10, 6)}px` : `${sp(12, 7)}px ${sp(16, 10)}px`};
  border-radius: ${sp(12, 7)}px;
  background: var(--hf-accent-10);
  border: ${sp(1.2, 1)}px solid var(--hf-accent-42);
  color: var(--hf-highlight);
  font-size: ${Math.max(14, Math.round(titleSize * (isCompactSplit ? 0.72 : 0.78)))}px;
  font-weight: 900;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
`;

  const hasText = Boolean((label || '').trim() || (subLabel || '').trim());
  const kpiHtml = kpiTokens.length > 0
    ? `<div class="bd-kpis">${kpiTokens.map((t) => `<div class="bd-kpi-pill">${escapeHtml(t)}</div>`).join('')}</div>`
    : '';
  const bodyHtml = `
<div class="bd-canvas" data-bd-type="${escapeHtml(assetType)}" data-bd-compact="${isCompactSplit ? '1' : '0'}">
  <div class="bd-grid"></div>
  <div class="bd-glow"></div>
  ${
    hasText
      ? `<div class="bd-frame">
          <div class="bd-tag">${escapeHtml(eyebrow)}</div>
          <div class="bd-rule"></div>
          ${label ? `<div class="bd-title">${escapeHtml(label)}</div>` : ''}
          ${subLabel ? `<div class="bd-sub">${escapeHtml(subLabel)}</div>` : ''}
          ${kpiHtml}
        </div>`
      : ''
  }
</div>`;

  const animInDur = Math.min(dur, 1.35);
  const scriptJs = `
    tl.fromTo('.bd-grid', { x: 0, y: 0 }, { x: ${gridDriftX}, y: ${gridDriftY}, duration: ${dur}, ease: 'none' }, 0);
    tl.fromTo('.bd-glow', { scale: 0.92, opacity: 0.65 }, { scale: 1.12, opacity: 1, duration: ${dur}, ease: 'sine.inOut' }, 0);
    if (document.querySelector('.bd-frame')) {
      tl.fromTo('.bd-frame', { opacity: 0, y: 22, scale: 0.97 }, { opacity: 1, y: 0, scale: 1, duration: ${Math.min(0.45, animInDur * 0.45).toFixed(3)}, ease: 'power3.out' }, 0.04);
      tl.fromTo('.bd-rule', { scaleX: 0, transformOrigin: 'center center' }, { scaleX: 1, duration: ${Math.min(0.50, animInDur * 0.48).toFixed(3)}, ease: 'power2.out' }, 0.18);
      if (document.querySelector('.bd-kpi-pill')) {
        tl.fromTo('.bd-kpi-pill', { opacity: 0, y: 12, scale: 0.92 }, { opacity: 1, y: 0, scale: 1, duration: 0.36, stagger: 0.10, ease: 'back.out(1.4)' }, 0.32);
      }
      ${holdAtEnd ? '' : `tl.to('.bd-frame', { opacity: 0.15, duration: 0.30, ease: 'power2.in' }, ${Math.max(0.6, dur - 0.32).toFixed(3)});`}
    }
  `;

  return wrapCompositionDocument({
    compositionId: `breakdown-${assetType}`,
    width,
    height,
    durationSec: dur,
    transparent: false,
    tokens,
    css,
    bodyHtml,
    scriptJs,
  });
}

// ---------------------------------------------------------------------------
// TIER 2: Kinetic Caption Track (single clip per scene w/ WordBoundary karaoke sync)
// ---------------------------------------------------------------------------
export interface HyperframesCaptionBeatItem {
  text: string;
  startSec: number;
  endSec: number;
  secondarySubCaption?: string;
  words?: Array<{ text: string; startSec: number; endSec: number; isHighlighted?: boolean }>;
}

export function buildCaptionTrackCompositionHtml(params: {
  beats: HyperframesCaptionBeatItem[];
  template?: DocRenderTemplate | null;
  brandTheme?: SignatureBrandThemeConfig | null;
  isHook?: boolean;
  highlightWords?: string[];
  suppressWindows?: Array<{ startSec: number; endSec: number }>;
  durationSec: number;
  width: number;
  height: number;
}): string {
  const { width, height, beats, isHook, suppressWindows = [] } = params;
  const dur = clampDuration(params.durationSec, 0.8, 180);
  const tokens = buildTemplateTokens(params.template, params.brandTheme);
  const isLandscape = width >= height;
  const isSplitLeft = tokens.frameMode === 'split_frame_left';
  const isSplitRight = tokens.frameMode === 'split_frame_right';
  const isLetterbox = tokens.frameMode === 'letterbox_239';
  const splitWin =
    isLandscape && (isSplitLeft || isSplitRight)
      ? getFramedOverlayWindow(tokens.frameMode, width, height)
      : null;
  const highlightSet = new Set(
    (params.highlightWords || []).map((w) => w.trim().toLowerCase()).filter(Boolean)
  );
  const fontSize = Math.round(
    (isLandscape ? height : width) *
      (splitWin ? (isHook ? 0.038 : 0.034) : isHook ? 0.044 : 0.039)
  );
  const maxBandW = splitWin
    ? splitWin.w
    : isLandscape
      ? Math.round(width * 0.82)
      : Math.round(width * 0.90);
  const bandBottom = Math.round(
    height * (isLandscape ? (isLetterbox ? 0.125 : splitWin ? 0.055 : 0.075) : 0.13)
  );
  const bandLeft = splitWin
    ? splitWin.x
    : Math.round((width - maxBandW) / 2);

  const isKeyWord = (w: { text: string; isHighlighted?: boolean }): boolean => {
    const clean = w.text.replace(/[।,.;:!?'"()[\]{}]/g, '').toLowerCase();
    const isNum = /[₹$€£\d%\u0966-\u096F]/.test(w.text);
    return Boolean(w.isHighlighted || isNum || (clean && highlightSet.has(clean)));
  };

  const resolveBeatTokens = (beat: HyperframesCaptionBeatItem) =>
    beat.words && beat.words.length > 0
      ? beat.words
      : beat.text
          .split(/\s+/)
          .filter(Boolean)
          .map((w) => ({ text: w, startSec: beat.startSec, endSec: beat.endSec, isHighlighted: false }));

  const beatsHtml = beats
    .map((beat, bi) => {
      const tokensList = resolveBeatTokens(beat);
      const wordsHtml = tokensList
        .map((w, wi) => {
          const isKey = isKeyWord(w);
          return `<span class="cap-w${isKey ? ' cap-w-key' : ''}" data-bi="${bi}" data-wi="${wi}">${escapeHtml(w.text)}</span>`;
        })
        .join(' ');
      return `
      <div class="cap-beat" id="cap-beat-${bi}" style="opacity:0; pointer-events:none;">
        <div class="cap-pill ${tokens.captionStyle === 'cinema_shadow' ? 'cap-shadow-only' : ''}">
          <div class="cap-line">${wordsHtml}</div>
          ${beat.secondarySubCaption ? `<div class="cap-sub">${escapeHtml(beat.secondarySubCaption)}</div>` : ''}
        </div>
      </div>`;
    })
    .join('\n');

  const sp = (px: number, minPx = 1) => scalePx(px, width, height, minPx);
  const restShadow = `0 ${sp(3, 2)}px ${sp(14, 6)}px rgba(0, 0, 0, 0.92), 0 1px ${sp(3, 2)}px rgba(0, 0, 0, 0.96)`;
  const css = `
.cap-stage {
  position: absolute;
  left: ${bandLeft}px;
  bottom: ${bandBottom}px;
  width: ${maxBandW}px;
  max-width: ${maxBandW}px;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  box-sizing: border-box;
}
.cap-beat {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  justify-content: center;
  box-sizing: border-box;
}
.cap-pill {
  max-width: 100%;
  padding: ${isLandscape ? (splitWin ? `${sp(10, 6)}px ${sp(20, 12)}px` : `${sp(12, 8)}px ${sp(26, 14)}px`) : `${sp(14, 8)}px ${sp(22, 12)}px`};
  border-radius: ${sp(16, 9)}px;
  background: var(--hf-bg-80);
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow: 0 ${sp(12, 6)}px ${sp(34, 14)}px rgba(0, 0, 0, 0.55);
  text-align: center;
  box-sizing: border-box;
}
.cap-pill.cap-shadow-only {
  background: transparent;
  border: none;
  box-shadow: none;
  padding: ${sp(6, 4)}px ${sp(12, 7)}px;
}
.cap-line {
  font-size: ${fontSize}px;
  font-weight: 800;
  line-height: 1.38;
  color: #FFFFFF;
  text-shadow: ${restShadow};
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.28em;
}
.cap-w {
  display: inline-block;
  padding: 0 ${sp(4, 2)}px;
  border-radius: ${sp(6, 3)}px;
  color: #FFFFFF;
  transition: none;
}
.cap-w.cap-w-key {
  color: var(--hf-highlight);
  font-weight: 900;
}
.cap-w.active {
  color: var(--hf-on-accent);
  background: var(--hf-accent);
  text-shadow: none;
}
.cap-sub {
  margin-top: ${sp(6, 3)}px;
  font-size: ${Math.max(13, Math.round(fontSize * 0.54))}px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.84);
  text-shadow: 0 ${sp(2, 1)}px ${sp(8, 4)}px rgba(0, 0, 0, 0.9);
}
`;

  const scriptSchedule = beats.map((b, bi) => ({
    bi,
    s: Math.max(0, Number(b.startSec.toFixed(3))),
    e: Math.min(dur, Math.max(b.startSec + 0.08, Number(b.endSec.toFixed(3)))),
    words: (b.words || []).map((w, wi) => ({
      wi,
      s: Math.max(0, Number(w.startSec.toFixed(3))),
      e: Math.min(dur, Math.max(w.startSec + 0.05, Number(w.endSec.toFixed(3)))),
      isKey: isKeyWord(w),
    })),
  }));

  const scriptJs = `
    var schedule = ${safeJsonForScript(scriptSchedule)};
    var suppress = ${safeJsonForScript(suppressWindows)};
    var keyColor = ${safeJsonForScript(tokens.highlight)};
    var restShadow = ${safeJsonForScript(restShadow)};
    function isSuppressed(s, e) {
      for (var i = 0; i < suppress.length; i++) {
        if (s >= suppress[i].startSec - 0.04 && e <= suppress[i].endSec + 0.04) return true;
      }
      return false;
    }
    schedule.forEach(function(b) {
      if (b.e <= b.s + 0.05 || isSuppressed(b.s, b.e)) return;
      var el = '#cap-beat-' + b.bi;
      tl.fromTo(el, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.14, ease: 'power2.out' }, b.s);
      tl.to(el, { opacity: 0, duration: 0.12, ease: 'power1.in' }, Math.max(b.s + 0.16, b.e - 0.12));
      b.words.forEach(function(w) {
        var wSel = '.cap-w[data-bi="' + b.bi + '"][data-wi="' + w.wi + '"]';
        var restColor = w.isKey ? keyColor : '#FFFFFF';
        tl.to(wSel, { backgroundColor: ${safeJsonForScript(tokens.accent)}, color: ${safeJsonForScript(tokens.onAccent)}, textShadow: 'none', scale: 1.05, duration: 0.05, ease: 'power1.out' }, w.s);
        tl.to(wSel, { backgroundColor: 'rgba(0,0,0,0)', color: restColor, textShadow: restShadow, scale: 1, duration: 0.07, ease: 'power1.in' }, Math.max(w.s + 0.06, w.e));
      });
    });
    suppress.forEach(function(sw) {
      if (sw.endSec <= sw.startSec) return;
      tl.to('.cap-stage', { opacity: 0, duration: 0.08 }, Math.max(0, sw.startSec));
      tl.to('.cap-stage', { opacity: 1, duration: 0.12 }, Math.min(duration - 0.02, sw.endSec));
    });
  `;

  return wrapCompositionDocument({
    compositionId: 'caption-track',
    width,
    height,
    durationSec: dur,
    transparent: true,
    tokens,
    css,
    bodyHtml: `<div class="cap-stage" data-frame-mode="${escapeHtml(tokens.frameMode)}" data-band-left="${bandLeft}" data-band-width="${maxBandW}" data-band-bottom="${bandBottom}">${beatsHtml}</div>`,
    scriptJs,
  });
}

// Helper to map EdgeWordBoundary timestamps onto a beat
export function buildCaptionBeatWords(params: {
  beatText: string;
  beatStartSec: number;
  beatEndSec: number;
  boundaries?: EdgeWordBoundary[];
  globalWordOffset?: number;
  leadingTrimSec?: number;
  sceneCapStartSec?: number;
}): Array<{ text: string; startSec: number; endSec: number }> {
  const words = params.beatText.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const totalDur = Math.max(0.2, params.beatEndSec - params.beatStartSec);
  const boundaries = params.boundaries || [];
  const offset = params.globalWordOffset || 0;
  const trim = params.leadingTrimSec || 0;
  const base = params.sceneCapStartSec ?? params.beatStartSec;

  if (boundaries.length > offset + 1) {
    return words.map((w, idx) => {
      const b = boundaries[offset + idx];
      if (b && Number.isFinite(b.offsetSec)) {
        const s = Math.max(params.beatStartSec, Math.min(params.beatEndSec - 0.06, base + Math.max(0, b.offsetSec - trim)));
        const nextB = boundaries[offset + idx + 1];
        const eRaw = nextB && Number.isFinite(nextB.offsetSec)
          ? base + Math.max(0, nextB.offsetSec - trim)
          : s + Math.max(0.18, b.durationSec || totalDur / words.length);
        return { text: w, startSec: s, endSec: Math.min(params.beatEndSec, Math.max(s + 0.08, eRaw)) };
      }
      const step = totalDur / words.length;
      const s = params.beatStartSec + idx * step;
      return { text: w, startSec: s, endSec: s + step };
    });
  }

  const step = totalDur / words.length;
  return words.map((w, idx) => {
    const s = params.beatStartSec + idx * step;
    return { text: w, startSec: s, endSec: s + step };
  });
}

// ---------------------------------------------------------------------------
// TIER 3: Chapter Intro Card
// ---------------------------------------------------------------------------
export function buildChapterCardCompositionHtml(params: {
  chapterNum: number;
  label: string;
  yearTag?: string;
  language?: string;
  template?: DocRenderTemplate | null;
  brandTheme?: SignatureBrandThemeConfig | null;
  durationSec: number;
  width: number;
  height: number;
  holdAtEnd?: boolean;
}): string {
  const { width, height, chapterNum, label, yearTag, language, holdAtEnd } = params;
  const dur = clampDuration(params.durationSec, 0.75, 6);
  const tokens = buildTemplateTokens(params.template, params.brandTheme);
  const isHi = (language || 'hi').toLowerCase() === 'hi';
  const cleanLabel = stripChapterTimestampPrefix(label) || (isHi ? 'मुख्य अध्याय' : 'Key Chapter');
  const chapterWord = isHi ? `अध्याय ${String(chapterNum).padStart(2, '0')}` : `CHAPTER ${String(chapterNum).padStart(2, '0')}`;
  const exitStart = Math.max(0.6, dur - 0.28).toFixed(3);
  const numSize = Math.round(Math.min(width, height) * 0.13);
  const titleSize = Math.max(30, Math.round(Math.min(width, height) * 0.056));

  const sp = (px: number, minPx = 1) => scalePx(px, width, height, minPx);
  const css = `
.ch-backdrop {
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 50% 42%, var(--hf-surface-97), var(--hf-bg-98) 72%);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8%;
}
.ch-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: ${sp(14, 8)}px;
  max-width: 82%;
}
.ch-num {
  font-size: ${numSize}px;
  font-weight: 900;
  line-height: 0.9;
  color: var(--hf-accent-24);
  letter-spacing: 0.04em;
}
.ch-eyebrow {
  font-size: ${Math.max(13, Math.round(titleSize * 0.34))}px;
  font-weight: 800;
  letter-spacing: 0.22em;
  color: var(--hf-accent);
  text-transform: uppercase;
}
.ch-rule {
  width: ${sp(140, 84)}px;
  height: ${sp(4, 2)}px;
  border-radius: 999px;
  background: linear-gradient(90deg, transparent, var(--hf-accent), transparent);
}
.ch-title {
  font-family: var(--hf-serif);
  font-size: ${titleSize}px;
  font-weight: 800;
  line-height: 1.24;
  color: var(--hf-text);
  text-shadow: 0 ${sp(10, 5)}px ${sp(30, 12)}px rgba(0, 0, 0, 0.6);
}
.ch-year {
  margin-top: ${sp(4, 2)}px;
  padding: ${sp(5, 3)}px ${sp(16, 10)}px;
  border-radius: 999px;
  border: ${sp(1.5, 1)}px solid var(--hf-border);
  font-size: ${Math.max(12, Math.round(titleSize * 0.30))}px;
  font-weight: 800;
  color: var(--hf-highlight);
  letter-spacing: 0.14em;
}
`;

  const bodyHtml = `
<div class="ch-backdrop">
  <div class="ch-card">
    <div class="ch-num">${String(chapterNum).padStart(2, '0')}</div>
    <div class="ch-eyebrow">${escapeHtml(chapterWord)}</div>
    <div class="ch-rule"></div>
    <div class="ch-title">${escapeHtml(cleanLabel)}</div>
    ${yearTag ? `<div class="ch-year">${escapeHtml(yearTag)}</div>` : ''}
  </div>
</div>`;

  const chHoldStart = Math.min(dur * 0.45, 0.78);
  const chHoldDur = Math.max(0, (holdAtEnd ? dur - 0.1 : dur - 0.30) - chHoldStart);
  const chAmbient = chHoldDur > 0.35
    ? `tl.to('.ch-card', { scale: 1.018, duration: ${chHoldDur.toFixed(3)}, ease: 'sine.inOut' }, ${chHoldStart.toFixed(3)});
       tl.to('.ch-rule', { opacity: 0.72, duration: ${(chHoldDur * 0.5).toFixed(3)}, ease: 'sine.inOut', yoyo: true, repeat: 1 }, ${chHoldStart.toFixed(3)});`
    : '';
  const scriptJs = `
    tl.fromTo('.ch-backdrop', { opacity: 0 }, { opacity: 1, duration: 0.22, ease: 'power2.out' }, 0);
    tl.fromTo('.ch-num', { opacity: 0, scale: 1.25 }, { opacity: 1, scale: 1, duration: 0.45, ease: 'power3.out' }, 0.04);
    tl.fromTo('.ch-eyebrow', { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.32, ease: 'power2.out' }, 0.12);
    tl.fromTo('.ch-rule', { scaleX: 0 }, { scaleX: 1, duration: 0.46, ease: 'power2.out' }, 0.18);
    tl.fromTo('.ch-title', { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.40, ease: 'power3.out' }, 0.22);
    if (document.querySelector('.ch-year')) {
      tl.fromTo('.ch-year', { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.30, ease: 'power2.out' }, 0.34);
    }
    ${chAmbient}
    ${holdAtEnd ? '' : `tl.to('.ch-backdrop', { opacity: 0, duration: 0.26, ease: 'power2.in' }, ${exitStart});`}
  `;

  return wrapCompositionDocument({
    compositionId: 'chapter-card',
    width,
    height,
    durationSec: dur,
    transparent: true,
    tokens,
    css,
    bodyHtml,
    scriptJs,
  });
}

// ---------------------------------------------------------------------------
// TIER 3: Bold Text Beat Card (Kinetic Pull-Quote)
// ---------------------------------------------------------------------------
export function buildBoldTextBeatCompositionHtml(params: {
  headline: string;
  subLabel: string;
  highlightWords?: string[];
  template?: DocRenderTemplate | null;
  brandTheme?: SignatureBrandThemeConfig | null;
  durationSec: number;
  width: number;
  height: number;
  holdAtEnd?: boolean;
}): string {
  const { width, height, headline, subLabel, highlightWords = [], holdAtEnd } = params;
  const dur = clampDuration(params.durationSec, 0.8, 10);
  const tokens = buildTemplateTokens(params.template, params.brandTheme);
  const isLandscape = width >= height;
  const winBox = isLandscape ? getFramedOverlayWindow(tokens.frameMode, width, height) : null;
  const btBox = computeBoldTextCardLayoutBox(width, height, tokens.frameMode);
  const cardW = btBox.w;
  const exitStart = Math.max(0.5, dur - 0.26).toFixed(3);
  const hlSet = new Set(highlightWords.map((w) => w.trim().toLowerCase()).filter(Boolean));
  const styledWords = headline
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      const clean = w.replace(/[।,.;:!?'"()[\]{}]/g, '').toLowerCase();
      const hit = /[₹$€£\d%]/.test(w) || (clean && hlSet.has(clean));
      return `<span class="bt-w ${hit ? 'bt-hl' : ''}">${escapeHtml(w)}</span>`;
    })
    .join(' ');
  const headlineSize = winBox
    ? Math.max(24, Math.min(Math.round(winBox.h * 0.105), Math.round(cardW * 0.058)))
    : Math.max(30, Math.round(Math.min(width, height) * 0.056));

  const sp = (px: number, minPx = 1) => scalePx(px, width, height, minPx);
  const css = `
.bt-wrap {
  position: absolute;
  ${winBox ? `left: ${winBox.x}px; top: ${winBox.y}px; width: ${winBox.w}px; height: ${winBox.h}px;` : 'inset: 0;'}
  display: flex;
  align-items: center;
  justify-content: center;
}
.bt-card {
  width: ${cardW}px;
  padding: ${Math.round(Math.min(width, height) * 0.045)}px ${Math.round(Math.min(width, height) * 0.055)}px;
  border-radius: ${sp(22, 12)}px;
  background: linear-gradient(155deg, var(--hf-bg-94), var(--hf-surface-92));
  border: ${sp(2, 1)}px solid var(--hf-border);
  border-left: ${sp(8, 4)}px solid var(--hf-accent);
  box-shadow: 0 ${sp(28, 12)}px ${sp(70, 24)}px rgba(0, 0, 0, 0.60);
  display: flex;
  flex-direction: column;
  gap: ${sp(16, 9)}px;
}
.bt-sub {
  font-size: ${Math.max(12, Math.round(headlineSize * 0.30))}px;
  font-weight: 800;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--hf-accent);
}
.bt-headline {
  font-size: ${headlineSize}px;
  font-weight: 900;
  line-height: 1.26;
  color: var(--hf-text);
  display: flex;
  flex-wrap: wrap;
  gap: 0.24em;
}
.bt-w { display: inline-block; }
.bt-hl {
  color: var(--hf-accent);
  border-bottom: ${sp(3, 2)}px solid var(--hf-accent);
  padding-bottom: 1px;
}
`;

  const bodyHtml = `
<div class="bt-wrap">
  <div class="bt-card">
    <div class="bt-sub">${escapeHtml(subLabel)}</div>
    <div class="bt-headline">${styledWords}</div>
  </div>
</div>`;

  const btHoldStart = Math.min(dur * 0.48, 0.72);
  const btHoldDur = Math.max(0, (holdAtEnd ? dur - 0.1 : dur - 0.28) - btHoldStart);
  const btAmbient = btHoldDur > 0.32
    ? `tl.to('.bt-card', { y: -3, scale: 1.012, duration: ${btHoldDur.toFixed(3)}, ease: 'sine.inOut' }, ${btHoldStart.toFixed(3)});`
    : '';
  const scriptJs = `
    tl.fromTo('.bt-card', { opacity: 0, x: -36, scale: 0.96 }, { opacity: 1, x: 0, scale: 1, duration: 0.34, ease: 'power3.out' }, 0);
    tl.fromTo('.bt-w', { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.24, stagger: 0.045, ease: 'power2.out' }, 0.14);
    ${btAmbient}
    ${holdAtEnd ? '' : `tl.to('.bt-card', { opacity: 0, x: 24, duration: 0.24, ease: 'power2.in' }, ${exitStart});`}
  `;

  return wrapCompositionDocument({
    compositionId: 'bold-text-beat',
    width,
    height,
    durationSec: dur,
    transparent: true,
    tokens,
    css,
    bodyHtml,
    scriptJs,
  });
}

// ---------------------------------------------------------------------------
// TIER 3: Animated Icon Callout Card
// ---------------------------------------------------------------------------
function iconSvgPath(icon: MotionIconKind): string {
  switch (icon) {
    case 'profit_up':
      return '<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>';
    case 'loss_down':
      return '<path d="M3 7l6 6 4-4 8 8"/><path d="M14 17h7v-7"/>';
    case 'scale_compare':
      return '<path d="M12 3v18"/><path d="M5 7h14"/><path d="M5 7l-3 7h6l-3-7z"/><path d="M19 7l-3 7h6l-3-7z"/>';
    case 'alert_shield':
      return '<path d="M12 2l8 4v6c0 5-3.5 9-8 10-4.5-1-8-5-8-10V6l8-4z"/><path d="M12 8v5"/><path d="M12 16h.01"/>';
    case 'bank_vault':
      return '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="12" cy="12" r="4"/><path d="M12 8v8M8 12h8"/>';
    case 'rupee_stack':
    default:
      return '<path d="M6 4h12M6 9h12M6 9c4 0 6 1.5 6 4s-2 3-6 3l7 5"/>';
  }
}

export function buildIconCalloutCompositionHtml(params: {
  icon: MotionIconKind;
  headline: string;
  statLabel?: string;
  sentiment: FinancialValueSentiment;
  template?: DocRenderTemplate | null;
  brandTheme?: SignatureBrandThemeConfig | null;
  durationSec: number;
  width: number;
  height: number;
  holdAtEnd?: boolean;
}): string {
  const { width, height, icon, headline, statLabel, sentiment, holdAtEnd } = params;
  const dur = clampDuration(params.durationSec, 0.8, 10);
  const tokens = buildTemplateTokens(params.template, params.brandTheme);
  const col = sentimentColor(sentiment, tokens);
  const isLandscape = width >= height;
  const icBox = computeIconCalloutLayoutBox(width, height, tokens.frameMode);
  const cardW = icBox.w;
  const exitStart = Math.max(0.5, dur - 0.25).toFixed(3);

  const sp = (px: number, minPx = 1) => scalePx(px, width, height, minPx);
  const badgeSize = sp(72, 42);
  const svgSize = sp(42, 24);
  const css = `
.ic-wrap {
  position: absolute;
  left: ${icBox.x}px;
  top: ${icBox.y}px;
  width: ${cardW}px;
}
.ic-card {
  display: flex;
  align-items: center;
  gap: ${sp(20, 10)}px;
  padding: ${sp(22, 12)}px ${sp(26, 14)}px;
  border-radius: ${sp(20, 10)}px;
  background: var(--hf-bg-94);
  border: ${sp(2, 1)}px solid ${col};
  box-shadow: 0 ${sp(24, 10)}px ${sp(56, 20)}px rgba(0, 0, 0, 0.56);
}
.ic-badge {
  width: ${badgeSize}px;
  height: ${badgeSize}px;
  flex-shrink: 0;
  border-radius: ${sp(16, 9)}px;
  background: ${sentimentBg(sentiment, tokens)};
  border: ${sp(1.5, 1)}px solid ${col};
  display: flex;
  align-items: center;
  justify-content: center;
}
.ic-body { display: flex; flex-direction: column; gap: ${sp(6, 3)}px; min-width: 0; }
.ic-stat {
  font-size: ${Math.max(15, Math.round(cardW * 0.042))}px;
  font-weight: 900;
  color: ${col};
  line-height: 1.1;
}
.ic-head {
  font-size: ${Math.max(16, Math.round(cardW * 0.036))}px;
  font-weight: 800;
  color: var(--hf-text);
  line-height: 1.28;
}
`;

  const bodyHtml = `
<div class="ic-wrap">
  <div class="ic-card">
    <div class="ic-badge">
      <svg class="ic-svg" viewBox="0 0 24 24" width="${svgSize}" height="${svgSize}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        ${iconSvgPath(icon)}
      </svg>
    </div>
    <div class="ic-body">
      ${statLabel ? `<div class="ic-stat">${escapeHtml(statLabel)}</div>` : ''}
      <div class="ic-head">${escapeHtml(headline)}</div>
    </div>
  </div>
</div>`;

  const scriptJs = `
    tl.fromTo('.ic-card', { opacity: 0, x: -48, scale: 0.94 }, { opacity: 1, x: 0, scale: 1, duration: 0.34, ease: 'back.out(1.4)' }, 0);
    var paths = document.querySelectorAll('.ic-svg path, .ic-svg rect, .ic-svg circle');
    paths.forEach(function(p) {
      if (p.getTotalLength) {
        var len = p.getTotalLength();
        gsap.set(p, { strokeDasharray: len, strokeDashoffset: len });
        tl.to(p, { strokeDashoffset: 0, duration: 0.55, ease: 'power2.out' }, 0.16);
      }
    });
    ${holdAtEnd ? '' : `tl.to('.ic-card', { opacity: 0, x: -24, duration: 0.22, ease: 'power2.in' }, ${exitStart});`}
  `;

  return wrapCompositionDocument({
    compositionId: 'icon-callout',
    width,
    height,
    durationSec: dur,
    transparent: true,
    tokens,
    css,
    bodyHtml,
    scriptJs,
  });
}

// ---------------------------------------------------------------------------
// TIER 3: Rolling Number Pop-In Badge
// ---------------------------------------------------------------------------
export interface NumberPopCountUpSpec {
  animatable: boolean;
  exactFinal: string;
  prefix: string;
  suffix: string;
  startValue: number;
  targetValue: number;
  decimals: number;
  groupingStyle: 'indian' | 'western' | 'none';
  explicitPlus: boolean;
  unicodeMinus: boolean;
  hasDevanagariDigits: boolean;
}

const DEVANAGARI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];

function toAsciiDigits(raw: string): string {
  return raw.replace(/[\u0966-\u096F]/g, (ch) => String(ch.charCodeAt(0) - 0x0966));
}

export function parseNumberPopCountUpSpec(displayValue: string): NumberPopCountUpSpec {
  const exactFinal = String(displayValue || '');
  const fallback: NumberPopCountUpSpec = {
    animatable: false,
    exactFinal,
    prefix: '',
    suffix: '',
    startValue: 0,
    targetValue: 0,
    decimals: 0,
    groupingStyle: 'none',
    explicitPlus: false,
    unicodeMinus: false,
    hasDevanagariDigits: false,
  };
  if (!exactFinal.trim()) return fallback;

  // Extract a single leading sign/currency prefix, numeric token, and trailing unit/suffix.
  const match = exactFinal.match(
    /^(\s*)([-−+]?\s*(?:(?:₹|\$|€|£|Rs\.?|INR|USD)\s*)?[-−+]?\s*)([\d\u0966-\u096F][\d,\u0966-\u096F]*(?:\.[\d\u0966-\u096F]+)?)(.*)$/i
  );
  if (!match) return fallback;

  const leadingWs = match[1] || '';
  const rawPrefix = match[2] || '';
  const rawNumToken = match[3] || '';
  const suffix = match[4] || '';

  // Avoid mis-animating compound multi-number expressions (e.g. "10 to 20" or "2020-2025").
  if (/[\d\u0966-\u096F]/.test(suffix)) return fallback;

  const hasDevanagariDigits = /[\u0966-\u096F]/.test(rawNumToken);
  const asciiNum = toAsciiDigits(rawNumToken);
  const dotIdx = asciiNum.indexOf('.');
  const decimals = dotIdx >= 0 ? Math.min(4, asciiNum.length - dotIdx - 1) : 0;
  const intPart = dotIdx >= 0 ? asciiNum.slice(0, dotIdx) : asciiNum;

  let groupingStyle: 'indian' | 'western' | 'none' = 'none';
  if (intPart.includes(',')) {
    groupingStyle = /^\d{1,2}(?:,\d{2})+,\d{3}$/.test(intPart) ? 'indian' : 'western';
  }

  const parsedAbs = Number(asciiNum.replace(/,/g, ''));
  if (!Number.isFinite(parsedAbs)) return fallback;

  const signMatch = rawPrefix.match(/[-−+]/);
  const signChar = signMatch ? signMatch[0] : '';
  const isNegative = signChar === '-' || signChar === '−';
  const unicodeMinus = signChar === '−';
  const explicitPlus = signChar === '+';
  // Keep currency symbol cleanly positioned without duplicating the sign during interpolation.
  const prefixNoSign = rawPrefix.replace(/[-−+]\s*/g, '');
  const prefix = `${leadingWs}${prefixNoSign}`;
  const targetValue = isNegative ? -parsedAbs : parsedAbs;

  if (parsedAbs === 0) return fallback;

  return {
    animatable: true,
    exactFinal,
    prefix,
    suffix,
    startValue: 0,
    targetValue,
    decimals,
    groupingStyle,
    explicitPlus,
    unicodeMinus,
    hasDevanagariDigits,
  };
}

export function formatNumberPopInterpolatedValue(raw: number, spec: NumberPopCountUpSpec): string {
  if (!spec.animatable) return spec.exactFinal;
  const neg = raw < 0 && Math.abs(raw) >= Math.pow(10, -(spec.decimals + 1)) * 0.5;
  const absVal = Math.abs(raw);
  const fixed = absVal.toFixed(spec.decimals);
  const parts = fixed.split('.');
  let intStr = parts[0];
  if (spec.groupingStyle === 'indian' && intStr.length > 3) {
    const last3 = intStr.slice(-3);
    const rest = intStr.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    intStr = `${rest},${last3}`;
  } else if (spec.groupingStyle === 'western' && intStr.length > 3) {
    intStr = intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  let numStr = parts.length > 1 ? `${intStr}.${parts[1]}` : intStr;
  if (spec.hasDevanagariDigits) {
    numStr = numStr.replace(/\d/g, (d) => DEVANAGARI_DIGITS[Number(d)] || d);
  }
  const signStr = neg ? (spec.unicodeMinus ? '−' : '-') : spec.explicitPlus ? '+' : '';
  return `${signStr}${spec.prefix}${numStr}${spec.suffix}`;
}

export function buildNumberPopInCompositionHtml(params: {
  event: ScriptNumberPopEvent;
  position: 'top_left' | 'top_right';
  template?: DocRenderTemplate | null;
  brandTheme?: SignatureBrandThemeConfig | null;
  durationSec: number;
  width: number;
  height: number;
  holdAtEnd?: boolean;
  compactBox?: CompactCanvasBox;
}): string {
  const { width, height, event, position, holdAtEnd, compactBox } = params;
  const dur = clampDuration(params.durationSec, 0.5, 8);
  const tokens = buildTemplateTokens(params.template, params.brandTheme);
  const col = sentimentColor(event.sentiment, tokens);
  const npBox = computeNumberPopLayoutBox(width, height, position, tokens.frameMode);
  const cardW = npBox.w;
  const fullCardX = npBox.x;
  const fullCardY = npBox.y;
  const outCanvasW = compactBox ? compactBox.canvasW : width;
  const outCanvasH = compactBox ? compactBox.canvasH : height;
  const cardX = compactBox ? compactBox.innerX : fullCardX;
  const cardY = compactBox ? compactBox.innerY : fullCardY;
  const exitStart = Math.max(0.45, dur - 0.24).toFixed(3);
  const countSpec = parseNumberPopCountUpSpec(event.displayValue);
  const countDur = Number(Math.min(Math.max(0.32, dur * 0.68), 0.90).toFixed(3));
  const countStart = 0.04;
  const valLen = Math.max(1, event.displayValue.length);
  const baseValFont = Math.max(26, Math.round(cardW * 0.125));
  const valFont = valLen > 12
    ? Math.max(22, Math.round(baseValFont * 0.78))
    : valLen > 9
      ? Math.max(24, Math.round(baseValFont * 0.88))
      : baseValFont;

  const sp = (px: number, minPx = 1) => scalePx(px, width, height, minPx);
  const css = `
.np-card {
  position: absolute;
  left: ${cardX}px;
  top: ${cardY}px;
  width: ${cardW}px;
  padding: ${sp(16, 10)}px ${sp(20, 12)}px;
  border-radius: ${sp(16, 9)}px;
  background: ${sentimentBg(event.sentiment, tokens)};
  border: ${sp(2, 1)}px solid ${col};
  box-shadow: 0 ${sp(20, 10)}px ${sp(48, 20)}px rgba(0, 0, 0, 0.58);
  display: flex;
  flex-direction: column;
  gap: ${sp(6, 3)}px;
  overflow: hidden;
  box-sizing: border-box;
}
.np-tag {
  font-size: ${Math.max(11, Math.round(cardW * 0.042))}px;
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: ${col};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.np-val {
  font-size: ${valFont}px;
  font-weight: 900;
  line-height: 1.1;
  color: #FFFFFF;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-height: ${Math.round(valFont * 1.12)}px;
}
.np-num {
  display: inline-block;
  font-variant-numeric: tabular-nums;
}
.np-ctx {
  font-size: ${Math.max(11, Math.round(cardW * 0.044))}px;
  font-weight: 600;
  color: var(--hf-muted);
  line-height: 1.25;
}
`;

  const initialValText = countSpec.animatable
    ? formatNumberPopInterpolatedValue(countSpec.startValue, countSpec)
    : countSpec.exactFinal;
  const bodyHtml = `
<div class="np-card" data-count-anim="${countSpec.animatable ? '1' : '0'}" data-final-value="${escapeHtml(countSpec.exactFinal)}">
  <div class="np-tag">${escapeHtml(event.sentimentTag || event.sentiment.toUpperCase())}</div>
  <div class="np-val"><span class="np-num">${escapeHtml(initialValText)}</span></div>
  ${event.contextLabel ? `<div class="np-ctx">${escapeHtml(event.contextLabel)}</div>` : ''}
</div>`;

  const scriptJs = `
    var npSpec = ${safeJsonForScript(countSpec)};
    var npDevDigits = ${safeJsonForScript(DEVANAGARI_DIGITS)};
    function formatNpValue(raw) {
      if (!npSpec.animatable) return npSpec.exactFinal;
      var eps = Math.pow(10, -(npSpec.decimals + 1)) * 0.5;
      var neg = raw < 0 && Math.abs(raw) >= eps;
      var fixed = Math.abs(raw).toFixed(npSpec.decimals);
      var parts = fixed.split('.');
      var intStr = parts[0];
      if (npSpec.groupingStyle === 'indian' && intStr.length > 3) {
        var last3 = intStr.slice(-3);
        var rest = intStr.slice(0, -3).replace(/\\B(?=(\\d{2})+(?!\\d))/g, ',');
        intStr = rest + ',' + last3;
      } else if (npSpec.groupingStyle === 'western' && intStr.length > 3) {
        intStr = intStr.replace(/\\B(?=(\\d{3})+(?!\\d))/g, ',');
      }
      var numStr = parts.length > 1 ? intStr + '.' + parts[1] : intStr;
      if (npSpec.hasDevanagariDigits) {
        numStr = numStr.replace(/\\d/g, function(d) { return npDevDigits[Number(d)] || d; });
      }
      var signStr = neg ? (npSpec.unicodeMinus ? '−' : '-') : (npSpec.explicitPlus ? '+' : '');
      return signStr + npSpec.prefix + numStr + npSpec.suffix;
    }
    var npEl = document.querySelector('.np-num');
    var npState = { v: npSpec.startValue };
    tl.fromTo('.np-card', { opacity: 0, scale: 0.72, y: -8 }, { opacity: 1, scale: 1, y: 0, duration: 0.30, ease: 'back.out(2.0)' }, 0);
    if (npEl && npSpec.animatable) {
      npEl.textContent = formatNpValue(npSpec.startValue);
      tl.fromTo(
        npState,
        { v: npSpec.startValue },
        {
          v: npSpec.targetValue,
          duration: ${countDur},
          ease: 'power3.out',
          onUpdate: function() { npEl.textContent = formatNpValue(npState.v); },
          onComplete: function() { npEl.textContent = npSpec.exactFinal; }
        },
        ${countStart}
      );
      tl.set(npEl, { textContent: npSpec.exactFinal }, ${(countStart + countDur).toFixed(3)});
    }
    var npHoldStart = ${(countStart + countDur + 0.05).toFixed(3)};
    var npHoldDur = Math.max(0, ${(holdAtEnd ? dur - 0.1 : dur - 0.26).toFixed(3)} - npHoldStart);
    if (npHoldDur > 0.32) {
      tl.to('.np-card', { scale: 1.03, y: -2, duration: npHoldDur * 0.5, ease: 'sine.inOut', yoyo: true, repeat: 1 }, npHoldStart);
    }
    ${holdAtEnd ? '' : `tl.to('.np-card', { opacity: 0, scale: 0.90, duration: 0.22, ease: 'power2.in' }, ${exitStart});`}
  `;

  return wrapCompositionDocument({
    compositionId: 'number-pop-in',
    width: outCanvasW,
    height: outCanvasH,
    durationSec: dur,
    transparent: true,
    tokens,
    css,
    bodyHtml,
    scriptJs,
  });
}

// ---------------------------------------------------------------------------
// TIER 3: Broadcast Lower Third
// ---------------------------------------------------------------------------
export function buildLowerThirdCompositionHtml(params: {
  lowerThird: MBLowerThirdOverlay;
  template?: DocRenderTemplate | null;
  brandTheme?: SignatureBrandThemeConfig | null;
  durationSec: number;
  width: number;
  height: number;
  holdAtEnd?: boolean;
  compactBox?: CompactCanvasBox;
}): string {
  const { width, height, lowerThird, holdAtEnd, compactBox } = params;
  const dur = clampDuration(params.durationSec, 0.6, 14);
  const tokens = buildTemplateTokens(params.template, params.brandTheme);
  const exitStart = Math.max(0.5, dur - 0.28).toFixed(3);
  const ltBox = computeLowerThirdLayoutBox(width, height, tokens.frameMode);
  const fullLeft = ltBox.x;
  const fullBottom = ltBox.bottom;
  const outCanvasW = compactBox ? compactBox.canvasW : width;
  const outCanvasH = compactBox ? compactBox.canvasH : height;
  const left = compactBox ? compactBox.innerX : fullLeft;
  const bottom = compactBox
    ? Math.max(8, compactBox.overlayY + compactBox.canvasH - (height - fullBottom))
    : fullBottom;

  const sp = (px: number, minPx = 1) => scalePx(px, width, height, minPx);
  const css = `
.lt-wrap {
  position: absolute;
  left: ${left}px;
  bottom: ${bottom}px;
  max-width: ${ltBox.w}px;
  display: flex;
  align-items: stretch;
  border-radius: ${sp(12, 7)}px;
  overflow: hidden;
  box-shadow: 0 ${sp(18, 8)}px ${sp(42, 18)}px rgba(0, 0, 0, 0.55);
}
.lt-bar {
  width: ${sp(7, 4)}px;
  background: var(--hf-accent);
  flex-shrink: 0;
}
.lt-body {
  padding: ${sp(14, 8)}px ${sp(22, 12)}px;
  background: var(--hf-bg-92);
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-left: none;
  display: flex;
  flex-direction: column;
  gap: ${sp(4, 2)}px;
}
.lt-title {
  font-size: ${Math.max(15, Math.round(Math.min(width, height) * 0.032))}px;
  font-weight: 800;
  color: var(--hf-text);
  line-height: 1.2;
}
.lt-sub {
  font-size: ${Math.max(12, Math.round(Math.min(width, height) * 0.021))}px;
  font-weight: 600;
  color: var(--hf-accent);
  line-height: 1.25;
}
.lt-src {
  font-size: ${Math.max(11, Math.round(Math.min(width, height) * 0.017))}px;
  font-weight: 600;
  color: var(--hf-muted);
}
`;

  const bodyHtml = `
<div class="lt-wrap">
  <div class="lt-bar"></div>
  <div class="lt-body">
    <div class="lt-title">${escapeHtml(lowerThird.title)}</div>
    ${lowerThird.subtitle ? `<div class="lt-sub">${escapeHtml(lowerThird.subtitle)}</div>` : ''}
    ${lowerThird.sourceTag ? `<div class="lt-src">${escapeHtml(lowerThird.sourceTag)}</div>` : ''}
  </div>
</div>`;

  const ltHoldStart = 0.42;
  const ltHoldDur = Math.max(0, (holdAtEnd ? dur - 0.08 : dur - 0.28) - ltHoldStart);
  const ltAmbient = ltHoldDur > 0.35
    ? `tl.to('.lt-bar', { opacity: 0.68, duration: ${(ltHoldDur * 0.5).toFixed(3)}, ease: 'sine.inOut', yoyo: true, repeat: 1 }, ${ltHoldStart.toFixed(3)});
       tl.to('.lt-wrap', { y: -2, duration: ${ltHoldDur.toFixed(3)}, ease: 'sine.inOut' }, ${ltHoldStart.toFixed(3)});`
    : '';
  const scriptJs = `
    tl.fromTo('.lt-wrap', { opacity: 0, x: -48 }, { opacity: 1, x: 0, duration: 0.34, ease: 'power3.out' }, 0);
    tl.fromTo('.lt-bar', { scaleY: 0, transformOrigin: 'top center' }, { scaleY: 1, duration: 0.28, ease: 'power2.out' }, 0.06);
    ${ltAmbient}
    ${holdAtEnd ? '' : `tl.to('.lt-wrap', { opacity: 0, x: -32, duration: 0.24, ease: 'power2.in' }, ${exitStart});`}
  `;

  return wrapCompositionDocument({
    compositionId: 'lower-third',
    width: outCanvasW,
    height: outCanvasH,
    durationSec: dur,
    transparent: true,
    tokens,
    css,
    bodyHtml,
    scriptJs,
  });
}

// ---------------------------------------------------------------------------
// TIER 3: Pattern Interrupt Stinger
// ---------------------------------------------------------------------------
export function computePatternInterruptLayoutBox(
  width: number,
  height: number,
  frameMode?: string
): { x: number; y: number; w: number; h: number } {
  const isLandscape = width >= height;
  const win = isLandscape ? getFramedOverlayWindow(frameMode, width, height) : null;
  if (win) {
    const padX = Math.max(10, Math.round(win.w * 0.02));
    const w = Math.max(220, win.w - padX * 2);
    const h = Math.round(Math.min(win.h * 0.44, height * 0.30));
    const x = win.x + Math.round((win.w - w) / 2);
    const y = win.y + Math.round((win.h - h) / 2);
    return { x, y, w, h };
  }
  const h = Math.round(height * 0.32);
  const y = Math.round((height - h) / 2);
  return { x: 0, y, w: width, h };
}

export function buildPatternInterruptCompositionHtml(params: {
  headline: string;
  tag: string;
  template?: DocRenderTemplate | null;
  brandTheme?: SignatureBrandThemeConfig | null;
  durationSec: number;
  width: number;
  height: number;
  holdAtEnd?: boolean;
}): string {
  const { width, height, headline, tag, holdAtEnd } = params;
  const dur = clampDuration(params.durationSec, 0.55, 6);
  const tokens = buildTemplateTokens(params.template, params.brandTheme);
  const exitStart = Math.max(0.45, dur - 0.24).toFixed(3);
  const box = computePatternInterruptLayoutBox(width, height, params.template?.frameMode);
  const isFramed = box.x > 0 || box.w < width;
  const padV = Math.round(isFramed ? Math.min(height * 0.032, box.h * 0.16) : height * 0.045);
  const padH = isFramed ? Math.round(box.w * 0.06) : Math.round(width * 0.08);
  const headSize = isFramed
    ? Math.max(22, Math.round(Math.min(box.w * 0.062, box.h * 0.24)))
    : Math.max(30, Math.round(Math.min(width, height) * 0.056));

  const sp = (px: number, minPx = 1) => scalePx(px, width, height, minPx);
  const css = `
.pi-band {
  position: absolute;
  left: ${box.x}px;
  top: ${box.y}px;
  width: ${box.w}px;
  min-height: ${box.h}px;
  max-height: ${box.h}px;
  padding: ${padV}px ${padH}px;
  background: linear-gradient(90deg, var(--hf-bg-96), var(--hf-surface-96), var(--hf-bg-96));
  border-top: ${sp(4, 2)}px solid var(--hf-accent);
  border-bottom: ${sp(4, 2)}px solid var(--hf-accent);
  ${isFramed ? `border-radius: ${sp(10, 6)}px; border-left: 1px solid rgba(255,255,255,0.14); border-right: 1px solid rgba(255,255,255,0.14);` : ''}
  box-shadow: 0 ${sp(30, 14)}px ${sp(90, 32)}px rgba(0, 0, 0, 0.72);
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  text-align: center;
  gap: ${isFramed ? sp(8, 5) : sp(12, 7)}px;
  overflow: hidden;
  box-sizing: border-box;
}
.pi-tag {
  padding: ${sp(5, 3)}px ${sp(16, 10)}px;
  border-radius: ${sp(6, 4)}px;
  background: var(--hf-accent);
  color: var(--hf-on-accent);
  font-size: ${Math.max(11, Math.round(Math.min(width, height) * (isFramed ? 0.018 : 0.022)))}px;
  font-weight: 900;
  letter-spacing: 0.18em;
  text-transform: uppercase;
}
.pi-head {
  font-size: ${headSize}px;
  font-weight: 900;
  color: #FFFFFF;
  line-height: 1.24;
  max-width: ${isFramed ? '94%' : '88%'};
}
`;

  const bodyHtml = `
<div class="pi-band">
  <div class="pi-tag">${escapeHtml(tag)}</div>
  <div class="pi-head">${escapeHtml(headline)}</div>
</div>`;

  const scriptJs = `
    tl.fromTo('.pi-band', { opacity: 0, scaleY: 0.08 }, { opacity: 1, scaleY: 1, duration: 0.24, ease: 'power3.out' }, 0);
    tl.fromTo('.pi-tag', { opacity: 0, y: -12 }, { opacity: 1, y: 0, duration: 0.22, ease: 'back.out(1.8)' }, 0.12);
    tl.fromTo('.pi-head', { opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1, duration: 0.28, ease: 'power3.out' }, 0.16);
    ${holdAtEnd ? '' : `tl.to('.pi-band', { opacity: 0, scaleY: 0.08, duration: 0.22, ease: 'power2.in' }, ${exitStart});`}
  `;

  return wrapCompositionDocument({
    compositionId: 'pattern-interrupt',
    width,
    height,
    durationSec: dur,
    transparent: true,
    tokens,
    css,
    bodyHtml,
    scriptJs,
  });
}

// ---------------------------------------------------------------------------
// TIER 3: Full-Frame Animated Outro / CTA End Card — OPAQUE MP4
// ---------------------------------------------------------------------------
export function buildOutroEndCardCompositionHtml(params: {
  ctaLine: string;
  disclaimer?: string;
  brandWordmark?: string;
  brandHandle?: string;
  variant?: MBOutroVariantId;
  template?: DocRenderTemplate | null;
  brandTheme?: SignatureBrandThemeConfig | null;
  durationSec: number;
  width: number;
  height: number;
  holdAtEnd?: boolean;
}): string {
  const { width, height, ctaLine, disclaimer, brandWordmark, brandHandle, holdAtEnd } = params;
  const variant: MBOutroVariantId = params.variant || 'classic_vault';
  const dur = clampDuration(params.durationSec, 1.5, 15);
  const tokens = buildTemplateTokens(params.template, params.brandTheme);
  const isLandscape = width >= height;
  const exitStart = Math.max(2.0, dur - 0.55).toFixed(3);
  const wordmark = brandWordmark || 'Finance ki files';
  const handle = brandHandle || '@financekifiles';
  const safeCta = ctaLine || 'अगले विश्लेषण के लिए सब्सक्राइब करें';
  const safeDisclaimer = disclaimer || 'यह वीडियो केवल शैक्षिक और जानकारी के उद्देश्य से है।';
  const sp = (px: number, minPx = 1) => scalePx(px, width, height, minPx);
  const minDim = Math.min(width, height);
  const brandSize = Math.max(18, Math.round(minDim * 0.044));
  const handleSize = Math.max(12, Math.round(minDim * 0.022));
  const ctaSize = Math.max(20, Math.round(minDim * (variant === 'split_accent_band' && isLandscape ? 0.046 : 0.050)));
  const slotFont = Math.max(11, Math.round(minDim * 0.019));
  const footSize = Math.max(minDim >= 1000 ? 18 : 12, Math.round(minDim * 0.0195));
  const bgDeep = mixHexRgb(tokens.primaryBg, '#000000', 0.24, tokens.primaryBg);
  const surfaceWarm = mixHexRgb(tokens.primarySurface, tokens.accent, 0.08, tokens.primarySurface);

  let variantCss = '';
  let chromeHtml = '';
  let bodyContentHtml = '';
  let variantAnimJs = '';

  const slotsHtml = `
    <div class="out-slots">
      <div class="out-slot">NEXT EPISODE</div>
      <div class="out-slot">PLAYLIST</div>
    </div>`;

  if (variant === 'split_accent_band') {
    variantCss = `
.out-bg {
  background: linear-gradient(135deg, ${bgDeep} 0%, ${tokens.primaryBg} 62%, ${tokens.primarySurface} 100%);
  padding: ${isLandscape ? '6% 6% 6% 8.5%' : '10% 7%'};
  text-align: ${isLandscape ? 'left' : 'center'};
  align-items: ${isLandscape ? 'flex-start' : 'center'};
}
.out-split-stripe {
  position: absolute;
  left: 0;
  top: 0;
  width: ${Math.max(10, Math.round(width * 0.016))}px;
  height: 100%;
  background: linear-gradient(180deg, var(--hf-highlight), var(--hf-accent));
  z-index: 3;
}
.out-split-bar {
  position: absolute;
  left: ${Math.round(width * 0.052)}px;
  top: 16%;
  width: ${sp(6, 3)}px;
  height: 62%;
  border-radius: ${sp(3, 2)}px;
  background: var(--hf-accent);
  opacity: 0.72;
  z-index: 2;
}
.out-split-grid {
  position: relative;
  z-index: 2;
  width: 100%;
  flex: 1;
  display: flex;
  flex-direction: ${isLandscape ? 'row' : 'column'};
  align-items: center;
  justify-content: ${isLandscape ? 'space-between' : 'center'};
  gap: ${isLandscape ? sp(48, 22) : sp(28, 14)}px;
}
.out-split-left {
  flex: ${isLandscape ? '1.18' : '0 0 auto'};
  display: flex;
  flex-direction: column;
  align-items: ${isLandscape ? 'flex-start' : 'center'};
  gap: ${sp(16, 9)}px;
}
.out-rule {
  width: ${Math.round(width * 0.16)}px;
  height: ${sp(4, 2)}px;
  border-radius: ${sp(2, 1)}px;
  background: var(--hf-highlight);
}
.out-cta {
  max-width: ${isLandscape ? '96%' : '88%'};
}
.out-cta-pill {
  display: inline-block;
  margin-top: ${sp(6, 3)}px;
  padding: ${sp(12, 7)}px ${sp(26, 14)}px;
  border-radius: ${sp(4, 2)}px;
  background: var(--hf-highlight);
  color: var(--hf-on-highlight);
  font-size: ${Math.max(11, Math.round(minDim * 0.020))}px;
  font-weight: 900;
  letter-spacing: 0.09em;
  text-transform: uppercase;
}
.out-slots {
  flex: ${isLandscape ? '0.88' : '0 0 auto'};
  flex-direction: ${isLandscape ? 'column' : 'row'};
  align-items: ${isLandscape ? 'stretch' : 'center'};
  gap: ${isLandscape ? sp(22, 12) : sp(16, 8)}px;
  width: ${isLandscape ? 'auto' : '100%'};
}
.out-slot {
  width: ${isLandscape ? '100%' : '46%'};
  border-style: solid;
  border-color: var(--hf-accent-55);
  border-left: ${sp(5, 3)}px solid var(--hf-highlight);
  border-radius: ${sp(8, 4)}px;
  background: var(--hf-bg-80);
}
.out-foot {
  max-width: 100%;
  text-align: ${isLandscape ? 'left' : 'center'};
}
`;
    chromeHtml = `<div class="out-split-stripe"></div><div class="out-split-bar"></div>`;
    bodyContentHtml = `
  <div class="out-split-grid">
    <div class="out-split-left">
      <div class="out-top">
        <div class="out-brand">${escapeHtml(wordmark)}</div>
        <div class="out-handle">${escapeHtml(handle)}</div>
      </div>
      <div class="out-rule"></div>
      <div class="out-cta">${escapeHtml(safeCta)}</div>
      <div class="out-cta-pill">SUBSCRIBE • NEXT FILE</div>
    </div>
    ${slotsHtml}
  </div>
  <div class="out-foot">${escapeHtml(safeDisclaimer)}</div>`;
    variantAnimJs = `
    tl.fromTo('.out-split-stripe', { scaleY: 0, transformOrigin: 'top center' }, { scaleY: 1, duration: 0.45, ease: 'power3.out' }, 0);
    tl.fromTo('.out-split-bar', { scaleY: 0, transformOrigin: 'top center' }, { scaleY: 1, duration: 0.50, ease: 'power2.out' }, 0.12);
    tl.fromTo('.out-top', { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.44, ease: 'power3.out' }, 0.10);
    tl.fromTo('.out-rule', { scaleX: 0, transformOrigin: 'left center' }, { scaleX: 1, duration: 0.40, ease: 'power2.out' }, 0.22);
    tl.fromTo('.out-cta', { opacity: 0, x: -20 }, { opacity: 1, x: 0, duration: 0.46, ease: 'power3.out' }, 0.26);
    tl.fromTo('.out-cta-pill', { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.36, ease: 'back.out(1.6)' }, 0.40);
    tl.fromTo('.out-slot', { opacity: 0, x: 28 }, { opacity: 1, x: 0, duration: 0.42, stagger: 0.14, ease: 'power3.out' }, 0.38);
    tl.fromTo('.out-foot', { opacity: 0 }, { opacity: 1, duration: 0.42 }, 0.62);`;
  } else if (variant === 'editorial_framed_card') {
    variantCss = `
.out-bg {
  background: radial-gradient(circle at 50% 45%, ${tokens.primarySurface}, ${tokens.primaryBg} 68%, ${bgDeep} 100%);
  padding: ${isLandscape ? '6.5% 8%' : '9% 7%'};
}
.out-card-frame {
  position: absolute;
  inset: ${isLandscape ? '6% 6.5%' : '6.5% 5.5%'};
  border-radius: ${sp(6, 4)}px;
  background: var(--hf-bg-90);
  border: ${sp(1.5, 1)}px solid var(--hf-border);
  z-index: 1;
}
.out-corner {
  position: absolute;
  width: ${sp(30, 18)}px;
  height: ${sp(30, 18)}px;
  border-color: var(--hf-highlight);
  border-style: solid;
  z-index: 3;
}
.out-c-tl { top: ${isLandscape ? '6%' : '6.5%'}; left: ${isLandscape ? '6.5%' : '5.5%'}; border-width: ${sp(3, 2)}px 0 0 ${sp(3, 2)}px; }
.out-c-tr { top: ${isLandscape ? '6%' : '6.5%'}; right: ${isLandscape ? '6.5%' : '5.5%'}; border-width: ${sp(3, 2)}px ${sp(3, 2)}px 0 0; }
.out-c-bl { bottom: ${isLandscape ? '6%' : '6.5%'}; left: ${isLandscape ? '6.5%' : '5.5%'}; border-width: 0 0 ${sp(3, 2)}px ${sp(3, 2)}px; }
.out-c-br { bottom: ${isLandscape ? '6%' : '6.5%'}; right: ${isLandscape ? '6.5%' : '5.5%'}; border-width: 0 ${sp(3, 2)}px ${sp(3, 2)}px 0; }
.out-dossier-kicker {
  position: relative;
  z-index: 2;
  padding: ${sp(4, 2)}px ${sp(14, 8)}px;
  border: 1px solid var(--hf-accent-45);
  border-radius: ${sp(4, 2)}px;
  color: var(--hf-highlight);
  font-size: ${Math.max(10, Math.round(minDim * 0.016))}px;
  font-weight: 800;
  letter-spacing: 0.22em;
  text-transform: uppercase;
}
.out-cta-pill {
  padding: ${sp(10, 6)}px ${sp(26, 14)}px;
  border-radius: ${sp(4, 2)}px;
  background: var(--hf-surface-92);
  border: ${sp(2, 1)}px solid var(--hf-accent);
  color: var(--hf-text);
  font-size: ${Math.max(11, Math.round(minDim * 0.019))}px;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.out-slot {
  border-style: solid;
  border-radius: ${sp(6, 4)}px;
  border-color: var(--hf-accent-42);
  background: var(--hf-surface-72);
}
`;
    chromeHtml = `
      <div class="out-card-frame"></div>
      <div class="out-corner out-c-tl"></div>
      <div class="out-corner out-c-tr"></div>
      <div class="out-corner out-c-bl"></div>
      <div class="out-corner out-c-br"></div>`;
    bodyContentHtml = `
  <div class="out-top">
    <div class="out-dossier-kicker">END OF FILE</div>
    <div class="out-brand">${escapeHtml(wordmark)}</div>
    <div class="out-handle">${escapeHtml(handle)}</div>
  </div>
  <div class="out-mid">
    <div class="out-cta">${escapeHtml(safeCta)}</div>
    <div class="out-cta-pill">SUBSCRIBE FOR NEXT CASE STUDY</div>
    ${slotsHtml}
  </div>
  <div class="out-foot">${escapeHtml(safeDisclaimer)}</div>`;
    variantAnimJs = `
    tl.fromTo('.out-card-frame', { opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1, duration: 0.45, ease: 'power2.out' }, 0);
    tl.fromTo('.out-corner', { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: 0.35, stagger: 0.05, ease: 'back.out(2)' }, 0.12);
    tl.fromTo('.out-top', { opacity: 0, y: -14 }, { opacity: 1, y: 0, duration: 0.42, ease: 'power3.out' }, 0.18);
    tl.fromTo('.out-cta', { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.46, ease: 'power3.out' }, 0.28);
    tl.fromTo('.out-cta-pill', { opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1, duration: 0.34, ease: 'power2.out' }, 0.40);
    tl.fromTo('.out-slot', { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.40, stagger: 0.12, ease: 'power3.out' }, 0.46);
    tl.fromTo('.out-foot', { opacity: 0 }, { opacity: 1, duration: 0.42 }, 0.65);`;
  } else if (variant === 'minimal_cinematic') {
    const barH = Math.round(height * 0.068);
    variantCss = `
.out-bg {
  background: radial-gradient(circle at 50% 48%, ${tokens.primarySurface} 0%, ${tokens.primaryBg} 74%, ${bgDeep} 100%);
  padding: ${barH + Math.round(height * 0.04)}px 8%;
}
.out-bar-top, .out-bar-bot {
  position: absolute;
  left: 0;
  width: 100%;
  height: ${barH}px;
  background: ${bgDeep};
  z-index: 3;
}
.out-bar-top { top: 0; border-bottom: 1px solid var(--hf-accent-38); }
.out-bar-bot { bottom: 0; border-top: 1px solid var(--hf-accent-38); }
.out-brand { letter-spacing: 0.14em; }
.out-cinema-rule {
  width: ${Math.round(width * 0.12)}px;
  height: ${sp(2, 1)}px;
  background: var(--hf-accent);
}
.out-slot {
  border: 1px solid rgba(255, 255, 255, 0.24);
  border-radius: ${sp(3, 2)}px;
  background: rgba(255, 255, 255, 0.025);
}
`;
    chromeHtml = `<div class="out-bar-top"></div><div class="out-bar-bot"></div>`;
    bodyContentHtml = `
  <div class="out-top">
    <div class="out-brand">${escapeHtml(wordmark)}</div>
    <div class="out-handle">${escapeHtml(handle)}</div>
  </div>
  <div class="out-mid">
    <div class="out-cinema-rule"></div>
    <div class="out-cta">${escapeHtml(safeCta)}</div>
    ${slotsHtml}
  </div>
  <div class="out-foot">${escapeHtml(safeDisclaimer)}</div>`;
    variantAnimJs = `
    tl.fromTo('.out-bar-top', { y: -${barH} }, { y: 0, duration: 0.48, ease: 'power3.out' }, 0);
    tl.fromTo('.out-bar-bot', { y: ${barH} }, { y: 0, duration: 0.48, ease: 'power3.out' }, 0);
    tl.fromTo('.out-top', { opacity: 0, letterSpacing: '0.28em' }, { opacity: 1, letterSpacing: '0.14em', duration: 0.65, ease: 'power2.out' }, 0.16);
    tl.fromTo('.out-cinema-rule', { scaleX: 0 }, { scaleX: 1, duration: 0.46, ease: 'power2.out' }, 0.28);
    tl.fromTo('.out-cta', { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.52, ease: 'power2.out' }, 0.34);
    tl.fromTo('.out-slot', { opacity: 0 }, { opacity: 1, duration: 0.44, stagger: 0.18, ease: 'power1.out' }, 0.50);
    tl.fromTo('.out-foot', { opacity: 0 }, { opacity: 1, duration: 0.45 }, 0.72);`;
  } else if (variant === 'spotlight_emblem') {
    variantCss = `
.out-bg {
  background: radial-gradient(circle at 50% 42%, ${surfaceWarm} 0%, ${tokens.primarySurface} 44%, ${bgDeep} 100%);
  padding: ${isLandscape ? '6% 7%' : '10% 7%'};
}
.out-emblem-outer {
  position: absolute;
  width: ${Math.round(minDim * 0.78)}px;
  height: ${Math.round(minDim * 0.78)}px;
  border-radius: 50%;
  border: ${sp(1.5, 1)}px solid var(--hf-accent-24);
  top: 46%;
  left: 50%;
  transform: translate(-50%, -50%);
}
.out-emblem-inner {
  position: absolute;
  width: ${Math.round(minDim * 0.56)}px;
  height: ${Math.round(minDim * 0.56)}px;
  border-radius: 50%;
  border: ${sp(1.5, 1)}px dashed var(--hf-accent-28);
  top: 46%;
  left: 50%;
  transform: translate(-50%, -50%);
}
.out-emblem-bezel {
  position: absolute;
  inset: 5% 5%;
  border-radius: ${sp(18, 10)}px;
  border: ${sp(1.5, 1)}px solid var(--hf-accent-35);
  z-index: 1;
}
.out-emblem-badge {
  padding: ${sp(5, 3)}px ${sp(18, 10)}px;
  border-radius: 999px;
  background: var(--hf-accent-22);
  border: 1px solid var(--hf-accent);
  color: var(--hf-highlight);
  font-size: ${Math.max(10, Math.round(minDim * 0.017))}px;
  font-weight: 800;
  letter-spacing: 0.16em;
  text-transform: uppercase;
}
.out-cta-pill {
  padding: ${sp(11, 6)}px ${sp(28, 15)}px;
  border-radius: 999px;
  background: var(--hf-accent);
  color: var(--hf-on-accent);
  font-size: ${Math.max(11, Math.round(minDim * 0.019))}px;
  font-weight: 900;
  letter-spacing: 0.11em;
  text-transform: uppercase;
}
.out-slot {
  border: ${sp(1.5, 1)}px solid var(--hf-highlight-42);
  border-radius: ${sp(14, 8)}px;
  background: var(--hf-bg-72);
}
`;
    chromeHtml = `
      <div class="out-emblem-bezel"></div>
      <div class="out-emblem-outer"></div>
      <div class="out-emblem-inner"></div>`;
    bodyContentHtml = `
  <div class="out-top">
    <div class="out-emblem-badge">FEATURED ARCHIVE</div>
    <div class="out-brand">${escapeHtml(wordmark)}</div>
    <div class="out-handle">${escapeHtml(handle)}</div>
  </div>
  <div class="out-mid">
    <div class="out-cta">${escapeHtml(safeCta)}</div>
    <div class="out-cta-pill">SUBSCRIBE • TURN ON BELL</div>
    ${slotsHtml}
  </div>
  <div class="out-foot">${escapeHtml(safeDisclaimer)}</div>`;
    variantAnimJs = `
    tl.fromTo('.out-emblem-outer', { scale: 0.80, opacity: 0.2 }, { scale: 1.06, opacity: 0.85, duration: ${dur}, ease: 'sine.out' }, 0);
    tl.fromTo('.out-emblem-inner', { scale: 1.12, opacity: 0.15, rotation: 0 }, { scale: 0.96, opacity: 0.72, rotation: 24, duration: ${dur}, ease: 'none' }, 0);
    tl.fromTo('.out-emblem-bezel', { opacity: 0 }, { opacity: 1, duration: 0.40 }, 0.05);
    tl.fromTo('.out-top', { opacity: 0, scale: 0.90 }, { opacity: 1, scale: 1, duration: 0.48, ease: 'back.out(1.6)' }, 0.12);
    tl.fromTo('.out-cta', { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.48, ease: 'power3.out' }, 0.26);
    tl.fromTo('.out-cta-pill', { opacity: 0, scale: 0.86 }, { opacity: 1, scale: 1, duration: 0.36, ease: 'back.out(1.8)' }, 0.40);
    tl.fromTo('.out-slot', { opacity: 0, scale: 0.90 }, { opacity: 1, scale: 1, duration: 0.42, stagger: 0.14, ease: 'back.out(1.4)' }, 0.46);
    tl.fromTo('.out-foot', { opacity: 0 }, { opacity: 1, duration: 0.45 }, 0.68);`;
  } else {
    // classic_vault (default)
    variantCss = `
.out-ring {
  position: absolute;
  width: 72%;
  height: 72%;
  border-radius: 50%;
  border: ${sp(1.5, 1)}px solid var(--hf-accent-18);
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
}
.out-vault-border {
  position: absolute;
  inset: 4.5% 4%;
  border-radius: ${sp(12, 7)}px;
  border: ${sp(2, 1)}px solid var(--hf-accent-28);
  z-index: 1;
}
`;
    chromeHtml = `<div class="out-vault-border"></div><div class="out-ring"></div>`;
    bodyContentHtml = `
  <div class="out-top">
    <div class="out-brand">${escapeHtml(wordmark)}</div>
    <div class="out-handle">${escapeHtml(handle)}</div>
  </div>
  <div class="out-mid">
    <div class="out-cta">${escapeHtml(safeCta)}</div>
    ${slotsHtml}
  </div>
  <div class="out-foot">${escapeHtml(safeDisclaimer)}</div>`;
    variantAnimJs = `
    tl.fromTo('.out-ring', { scale: 0.85, opacity: 0.25 }, { scale: 1.15, opacity: 0.7, duration: ${dur}, ease: 'none' }, 0);
    tl.fromTo('.out-vault-border', { opacity: 0 }, { opacity: 1, duration: 0.40 }, 0.04);
    tl.fromTo('.out-top', { opacity: 0, y: -18 }, { opacity: 1, y: 0, duration: 0.45, ease: 'power3.out' }, 0.08);
    tl.fromTo('.out-cta', { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.50, ease: 'power3.out' }, 0.22);
    tl.fromTo('.out-slot', { opacity: 0, scale: 0.90 }, { opacity: 1, scale: 1, duration: 0.42, stagger: 0.14, ease: 'back.out(1.4)' }, 0.42);
    tl.fromTo('.out-foot', { opacity: 0 }, { opacity: 1, duration: 0.45 }, 0.65);`;
  }

  const css = `
.out-bg {
  position: relative;
  width: 100%;
  height: 100%;
  background: radial-gradient(circle at 50% 30%, ${tokens.primarySurface}, ${tokens.primaryBg} 74%);
  padding: ${isLandscape ? '6% 7%' : '10% 7%'};
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: center;
  text-align: center;
  overflow: hidden;
  box-sizing: border-box;
}
.out-top {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${sp(8, 4)}px;
}
.out-brand {
  font-size: ${brandSize}px;
  font-weight: 900;
  color: var(--hf-accent);
  letter-spacing: 0.06em;
}
.out-handle {
  font-size: ${handleSize}px;
  font-weight: 600;
  color: var(--hf-muted);
}
.out-mid {
  position: relative;
  z-index: 2;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${sp(20, 10)}px;
}
.out-cta {
  max-width: 82%;
  font-size: ${ctaSize}px;
  font-weight: 900;
  line-height: 1.25;
  color: #FFFFFF;
}
.out-slots {
  display: flex;
  justify-content: center;
  gap: ${isLandscape ? sp(40, 18) : sp(18, 9)}px;
  width: 100%;
}
.out-slot {
  width: ${isLandscape ? '34%' : '46%'};
  aspect-ratio: 16 / 9;
  border-radius: ${sp(16, 9)}px;
  border: ${sp(2, 1)}px dashed var(--hf-accent-45);
  background: rgba(255, 255, 255, 0.04);
  display: flex;
  align-items: center;
  justify-content: center;
  color: rgba(255, 255, 255, 0.56);
  font-size: ${slotFont}px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  box-sizing: border-box;
}
.out-foot {
  position: relative;
  z-index: 2;
  max-width: 88%;
  font-size: ${footSize}px;
  font-weight: 600;
  color: #F1F5F9;
  background: rgba(5, 8, 15, 0.72);
  padding: ${sp(8, 5)}px ${sp(18, 10)}px;
  border-radius: ${sp(6, 4)}px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  line-height: 1.42;
}
.out-progress {
  position: absolute;
  left: 0;
  bottom: 0;
  width: 100%;
  height: ${sp(6, 3)}px;
  background: rgba(255, 255, 255, 0.08);
  z-index: 4;
}
.out-progress-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, var(--hf-accent), var(--hf-highlight));
  transform-origin: left center;
}
${variantCss}
`;

  const bodyHtml = `
<div class="out-bg out-variant-${escapeHtml(variant)}" data-outro-variant="${escapeHtml(variant)}">
  ${chromeHtml}
  ${bodyContentHtml}
  <div class="out-progress"><div class="out-progress-fill"></div></div>
</div>`;

  const ambientStart = 0.85;
  const ambientDur = Math.max(0.6, dur - ambientStart - (holdAtEnd ? 0.05 : 0.45)).toFixed(3);
  const scriptJs = `
    ${variantAnimJs}
    tl.fromTo('.out-progress-fill', { scaleX: 0 }, { scaleX: 1, duration: ${dur}, ease: 'none' }, 0);
    // Continuous subtle full-duration breathing drift prevents dead static tail after entrance completes.
    tl.to('.out-slot', { y: -4, borderColor: 'var(--hf-highlight)', duration: ${ambientDur}, stagger: 0.16, ease: 'sine.inOut' }, ${ambientStart});
    tl.to('.out-cta', { scale: 1.022, duration: ${ambientDur}, ease: 'sine.inOut' }, ${ambientStart});
    ${holdAtEnd ? '' : `tl.to('.out-bg', { opacity: 0.08, duration: 0.50, ease: 'power2.in' }, ${exitStart});`}
  `;

  return wrapCompositionDocument({
    compositionId: 'outro-end-card',
    width,
    height,
    durationSec: dur,
    transparent: false,
    tokens,
    css,
    bodyHtml,
    scriptJs,
  });
}

// Re-export type hint for convenience
export type { MBSceneBeat };
