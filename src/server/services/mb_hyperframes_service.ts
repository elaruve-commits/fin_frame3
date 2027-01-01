import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  createRenderJob,
  defaultLogger,
  executeRenderJob,
  resolveConfig,
  type ProducerLogger,
  type RenderOutcome,
} from '@hyperframes/producer';

const quietProducerLogger: ProducerLogger = {
  debug() {},
  info() {},
  warn(message, meta) {
    if (process.env.DEBUG_HYPERFRAMES === '1') {
      defaultLogger.warn(message, meta);
    }
  },
  error(message, meta) {
    defaultLogger.error(message, meta);
  },
  isLevelEnabled(level) {
    return level === 'error' || (process.env.DEBUG_HYPERFRAMES === '1' && level === 'warn');
  },
};

export interface OverlayHoldPlan {
  totalDurSec: number;
  animInSec: number;
  holdSec: number;
  fadeOutStartSec: number;
  fadeOutDurSec: number;
}

export function computeOverlayHoldPlan(
  totalDurSec: number,
  maxAnimSec: number,
  fadeOutDurSec = 0.22
): OverlayHoldPlan {
  const safeTotal = Math.max(0.6, Number.isFinite(totalDurSec) ? totalDurSec : 2.0);
  const safeAnim = Math.max(0.6, Math.min(safeTotal, maxAnimSec));
  const holdSec = Math.max(0, Number((safeTotal - safeAnim).toFixed(3)));
  const safeFade = Math.min(fadeOutDurSec, Math.max(0.08, safeTotal * 0.25));
  const fadeOutStartSec = Math.max(0.15, Number((safeTotal - safeFade).toFixed(3)));
  return {
    totalDurSec: Number(safeTotal.toFixed(3)),
    animInSec: Number(safeAnim.toFixed(3)),
    holdSec,
    fadeOutStartSec,
    fadeOutDurSec: Number(safeFade.toFixed(3)),
  };
}

export interface HyperframesAvailability {
  available: boolean;
  chromePath: string | null;
  gsapPath: string | null;
  fontDir: string | null;
  missingFonts: string[];
  reason?: string;
}

export interface HyperframesRenderResult {
  ok: boolean;
  outputPath?: string;
  format?: 'webm' | 'mp4';
  durationMs: number;
  outcome?: RenderOutcome;
  fallbackReason?: string;
  cached?: boolean;
  cacheKey?: string;
  attempts?: number;
}

export interface PerActBudgetEntry {
  actId: string;
  sceneCount: number;
  allocatedMs: number;
  usedMs: number;
  exhausted: boolean;
}

export interface ActBudgetPlan {
  totalBudgetMs: number;
  outroReserveMs: number;
  scenePoolMs: number;
  acts: Record<string, PerActBudgetEntry>;
}

export type EffectiveGraphicsEngine =
  | 'hybrid_hyperframes'
  | 'hybrid_hyperframes_partial'
  | 'sharp';

export type HyperframesEncodingProfile =
  | 'standard_balanced'
  | 'standard_fast_encode'
  | 'preview_draft';

export interface HyperframesQualityResolution {
  quality: 'draft' | 'standard';
  requestedQuality: 'draft' | 'standard';
  encodingProfile: HyperframesEncodingProfile;
  resolutionTier: '1080p_plus' | '720p_or_lower';
  downgraded: boolean;
  downgradeReasons: string[];
  availableMemoryMb: number;
  minMemoryMb: number;
  remainingBudgetMs?: number;
  minBudgetMs: number;
}

export type HyperframesCadenceStrategy = 'native_30' | 'intentional_15_halfrate';

export interface HyperframesCadencePlan {
  overlayFps: 30 | 15;
  outroFps: 30 | 15;
  containerFps: 30;
  dupFactor: 1 | 2;
  strategy: HyperframesCadenceStrategy;
  reason: string;
}

export interface HyperframesVp9Config {
  vp9Deadline: 'good' | 'realtime';
  vp9CpuUsed: number;
}

export interface BalancedSceneBudgetPlan {
  sceneCount: number;
  totalBudgetMs: number;
  outroReserveMs: number;
  scenePoolMs: number;
  perSceneBudgetMs: number;
  perSceneClipCap: number;
  consistencyMode: 'balanced_per_scene';
  sceneUsedMs: number[];
  sceneClipsUsed: number[];
}

export interface HyperframesStats {
  attemptedClips: number;
  renderedClips: number;
  fallbackClips: number;
  fallbackPercentage: number;
  partialFallback: boolean;
  fullyFellBackToSharp: boolean;
  requestedEngine?: 'hybrid_hyperframes' | 'sharp';
  effectiveEngine?: EffectiveGraphicsEngine;
  totalMs: number;
  cacheHits: number;
  retriedClips: number;
  fallbackReasons: Record<string, number>;
  byKind: Record<string, { ok: number; fallback: number; ms: number }>;
  renderQuality?: 'draft' | 'standard';
  renderQualityRequested?: 'draft' | 'standard';
  encodingProfile?: HyperframesEncodingProfile;
  resolutionTier?: '1080p_plus' | '720p_or_lower';
  draftDowngradeReasons?: string[];
  availableMemoryMb?: number;
  karaokeCaptionsEnabled?: boolean;
  cadenceStrategy?: HyperframesCadenceStrategy;
  overlayFps?: number;
  outroFps?: number;
  vp9Deadline?: string;
  vp9CpuUsed?: number;
  consistencyMode?: 'balanced_per_scene';
  plannedPerSceneClipCap?: number;
  plannedPerSceneBudgetMs?: number;
  extendedHoldClips?: number;
  actBudgets?: Record<string, { allocatedMs: number; usedMs: number; sceneCount: number; exhausted: boolean }>;
}

export interface HyperframesCacheStats {
  enabled: boolean;
  cacheDir: string;
  entries: number;
  totalBytes: number;
  maxEntries: number;
  maxBytes: number;
}

export interface HyperframesCapabilities {
  gsapDataOverlays: boolean;
  gsapOutroCard: boolean;
  karaokeCaptionsEnabled: boolean;
  karaokeCaptionsMode: 'hyperframes_vp9_alpha' | 'sharp_word_sync';
  softwareChromiumOnly: boolean;
  aiVideoInterpolation: boolean;
  overlayFpsCinema: number;
  overlayFpsFast: number;
  containerFps: number;
  cadenceStrategy: HyperframesCadenceStrategy;
  vp9Deadline: string;
  vp9CpuUsed: number;
}

export interface HyperframesRuntimeSummary extends HyperframesAvailability {
  cache: HyperframesCacheStats;
  versionTag: string;
  availableMemoryMb: number;
  karaokeCaptionsEnabled: boolean;
  cinema1080pQuality: HyperframesQualityResolution;
  cinemaCadence: HyperframesCadencePlan;
  vp9Config: HyperframesVp9Config;
  capabilities: HyperframesCapabilities;
}

export const HYPERFRAMES_CACHE_VERSION = 'hf_v3_native30_good';
export const DEFAULT_HYPERFRAMES_CACHE_MAX_ENTRIES = 64;
export const DEFAULT_HYPERFRAMES_CACHE_MAX_BYTES = 256 * 1024 * 1024; // 256 MB

export function resolveHyperframesVp9Config(
  quality: 'draft' | 'standard' | 'high' = 'draft'
): HyperframesVp9Config {
  const envDeadline = String(process.env.HF_VP9_DEADLINE || '').trim().toLowerCase();
  const vp9Deadline: 'good' | 'realtime' =
    envDeadline === 'realtime' || envDeadline === 'good'
      ? envDeadline
      : 'good';
  const envCpuRaw = Number(process.env.HF_VP9_CPU_USED);
  const defaultCpu = quality === 'high' ? 2 : quality === 'standard' ? 3 : 4;
  const vp9CpuUsed =
    Number.isFinite(envCpuRaw) && envCpuRaw >= 0 && envCpuRaw <= 8
      ? Math.round(envCpuRaw)
      : defaultCpu;
  return { vp9Deadline, vp9CpuUsed };
}

export function resolveHyperframesCadence(params: {
  renderMode: string;
  availableMemoryMb?: number;
  minMemoryFor30FpsMb?: number;
}): HyperframesCadencePlan {
  const mode = String(params.renderMode || '').trim().toLowerCase();
  const memMb =
    params.availableMemoryMb === undefined
      ? detectEffectiveMemoryMb()
      : params.availableMemoryMb;
  const safeMemMb =
    typeof memMb === 'number' && Number.isFinite(memMb) && memMb > 0 ? Math.floor(memMb) : 0;
  const minMem30 = params.minMemoryFor30FpsMb ?? 1024;

  // Never emit 20fps into a 30fps container (uneven 2:1/3:2 judder).
  // Use native 30fps whenever RAM permits; otherwise intentional 15fps (exact 2x divisor).
  if (mode === 'fast') {
    return {
      overlayFps: 15,
      outroFps: 15,
      containerFps: 30,
      dupFactor: 2,
      strategy: 'intentional_15_halfrate',
      reason: 'fast_mode_uses_exact_half_rate_15fps',
    };
  }
  if (safeMemMb > 0 && safeMemMb < minMem30) {
    return {
      overlayFps: 15,
      outroFps: 15,
      containerFps: 30,
      dupFactor: 2,
      strategy: 'intentional_15_halfrate',
      reason: `low_memory_${safeMemMb}mb_below_${minMem30}mb_exact_half_rate_15fps`,
    };
  }
  return {
    overlayFps: 30,
    outroFps: 30,
    containerFps: 30,
    dupFactor: 1,
    strategy: 'native_30',
    reason: `native_30fps_1to1_cadence_${safeMemMb}mb`,
  };
}

export function planBalancedPerSceneBudgets(params: {
  sceneCount: number;
  totalBudgetMs: number;
  outroReserveMs?: number;
  maxClipsPerScene?: number;
}): BalancedSceneBudgetPlan {
  const sceneCount = Math.max(0, Math.floor(Number.isFinite(params.sceneCount) ? params.sceneCount : 0));
  const totalBudgetMs = Math.max(0, Math.floor(Number.isFinite(params.totalBudgetMs) ? params.totalBudgetMs : 0));
  const rawReserve = params.outroReserveMs ?? 45_000;
  const outroReserveMs = Math.max(0, Math.min(totalBudgetMs, Math.floor(Number.isFinite(rawReserve) ? rawReserve : 45_000)));
  const scenePoolMs = Math.max(0, totalBudgetMs - outroReserveMs);
  const perSceneBudgetMs = sceneCount > 0 ? Math.floor(scenePoolMs / sceneCount) : 0;
  const rawCap = Math.max(1, Math.floor(params.maxClipsPerScene ?? 4));
  // Ensure early scenes cannot starve late scenes: estimate ~14s per software Chromium overlay.
  const sustainableCap = perSceneBudgetMs > 0 ? Math.max(1, Math.floor(perSceneBudgetMs / 14_000)) : 1;
  const perSceneClipCap = Math.min(rawCap, Math.max(1, sustainableCap));
  return {
    sceneCount,
    totalBudgetMs,
    outroReserveMs,
    scenePoolMs,
    perSceneBudgetMs,
    perSceneClipCap,
    consistencyMode: 'balanced_per_scene',
    sceneUsedMs: Array(sceneCount).fill(0),
    sceneClipsUsed: Array(sceneCount).fill(0),
  };
}

export function resolveHyperframesCacheDir(overrideDir?: string): string {
  return overrideDir || process.env.HYPERFRAMES_CACHE_DIR || path.join(os.tmpdir(), 'hf_clip_cache');
}

export function isHyperframesCacheEnabled(explicit?: boolean): boolean {
  if (typeof explicit === 'boolean') return explicit;
  const raw = String(process.env.HYPERFRAMES_CACHE ?? '1').trim().toLowerCase();
  return raw !== '0' && raw !== 'false' && raw !== 'off';
}

export function buildHyperframesCacheKey(params: {
  html: string;
  format: 'webm' | 'mp4';
  fps: number;
  quality: 'draft' | 'standard' | 'high';
  minOutputBytes?: number;
}): string {
  const hash = crypto.createHash('sha256');
  hash.update(`${HYPERFRAMES_CACHE_VERSION}|${params.format}|${params.fps}|${params.quality}|`);
  hash.update(params.html, 'utf8');
  return hash.digest('hex').slice(0, 32);
}

export function normalizeFallbackReason(reason?: string): string {
  const raw = String(reason || 'unknown').trim().toLowerCase();
  if (!raw) return 'unknown';
  if (raw === 'aborted' || raw.includes('abort')) return 'aborted';
  if (raw.includes('budget_exhausted')) return 'budget_exhausted';
  if (raw.includes('hyperframes_timeout') || raw.includes('timed out') || raw === 'timeout') return 'timeout';
  if (raw.includes('chromium_not_found')) return 'chromium_not_found';
  if (raw.includes('gsap_bundle_not_found')) return 'gsap_bundle_not_found';
  if (raw.includes('devanagari_fonts_incomplete')) return 'devanagari_fonts_incomplete';
  if (raw.includes('devanagari_fonts_not_found')) return 'devanagari_fonts_not_found';
  if (raw.includes('empty_output_file') || raw.includes('below_min_size')) return 'empty_output_file';
  if (
    raw.includes('target closed') ||
    raw.includes('session closed') ||
    raw.includes('browser has disconnected') ||
    raw.includes('protocol error') ||
    raw.includes('execution context') ||
    raw.includes('crashed')
  ) {
    return 'browser_disconnected';
  }
  return raw.replace(/[^a-z0-9_:-]+/g, '_').slice(0, 64) || 'unknown';
}

export function shouldRetryHyperframesError(reason?: string): boolean {
  const normalized = normalizeFallbackReason(reason);
  return normalized === 'browser_disconnected' || normalized === 'timeout';
}

export function cleanupStaleHyperframesProjects(rootDir: string, maxAgeMs = 10 * 60_000): number {
  let removed = 0;
  try {
    if (!fs.existsSync(rootDir)) return 0;
    const now = Date.now();
    for (const name of fs.readdirSync(rootDir)) {
      if (!name.startsWith('hf_proj_')) continue;
      const full = path.join(rootDir, name);
      try {
        const st = fs.statSync(full);
        if (st.isDirectory() && now - st.mtimeMs >= maxAgeMs) {
          fs.rmSync(full, { recursive: true, force: true });
          removed += 1;
        }
      } catch {
        // ignore concurrent cleanup
      }
    }
  } catch {
    // ignore unreadable workRoot
  }
  return removed;
}

export function getHyperframesCacheStats(overrideDir?: string): HyperframesCacheStats {
  const cacheDir = resolveHyperframesCacheDir(overrideDir);
  const enabled = isHyperframesCacheEnabled();
  const maxEntries = DEFAULT_HYPERFRAMES_CACHE_MAX_ENTRIES;
  const maxBytes = DEFAULT_HYPERFRAMES_CACHE_MAX_BYTES;
  let entries = 0;
  let totalBytes = 0;
  try {
    if (fs.existsSync(cacheDir)) {
      for (const name of fs.readdirSync(cacheDir)) {
        if (!name.endsWith('.webm') && !name.endsWith('.mp4')) continue;
        try {
          const st = fs.statSync(path.join(cacheDir, name));
          if (st.isFile()) {
            entries += 1;
            totalBytes += st.size;
          }
        } catch {
          // ignore race
        }
      }
    }
  } catch {
    // ignore unreadable cache dir
  }
  return { enabled, cacheDir, entries, totalBytes, maxEntries, maxBytes };
}

export function pruneHyperframesCache(
  cacheDir: string,
  limits?: { maxEntries?: number; maxBytes?: number }
): { removedEntries: number; remainingEntries: number; remainingBytes: number } {
  const maxEntries = Math.max(0, limits?.maxEntries ?? DEFAULT_HYPERFRAMES_CACHE_MAX_ENTRIES);
  const maxBytes = Math.max(0, limits?.maxBytes ?? DEFAULT_HYPERFRAMES_CACHE_MAX_BYTES);
  let removedEntries = 0;
  if (!fs.existsSync(cacheDir)) {
    return { removedEntries: 0, remainingEntries: 0, remainingBytes: 0 };
  }

  const now = Date.now();
  const files: Array<{ fullPath: string; size: number; mtimeMs: number }> = [];
  for (const name of fs.readdirSync(cacheDir)) {
    const fullPath = path.join(cacheDir, name);
    try {
      const st = fs.statSync(fullPath);
      if (!st.isFile()) continue;
      if (name.endsWith('.tmp')) {
        if (now - st.mtimeMs > 5 * 60_000) {
          fs.unlinkSync(fullPath);
          removedEntries += 1;
        }
        continue;
      }
      if (!name.endsWith('.webm') && !name.endsWith('.mp4')) continue;
      files.push({ fullPath, size: st.size, mtimeMs: st.mtimeMs });
    } catch {
      // ignore concurrent unlink
    }
  }

  files.sort((a, b) => a.mtimeMs - b.mtimeMs);
  let remainingBytes = files.reduce((sum, f) => sum + f.size, 0);
  let remainingEntries = files.length;

  for (const f of files) {
    if (remainingEntries <= maxEntries && remainingBytes <= maxBytes) break;
    try {
      fs.unlinkSync(f.fullPath);
      remainingEntries -= 1;
      remainingBytes -= f.size;
      removedEntries += 1;
    } catch {
      // ignore concurrent unlink
    }
  }

  return { removedEntries, remainingEntries, remainingBytes };
}

const REQUIRED_FONT_FILES = [
  'NotoSansDevanagari-Regular.ttf',
  'NotoSansDevanagari-Bold.ttf',
  'NotoSerifDevanagari-Regular.ttf',
  'NotoSerifDevanagari-Bold.ttf',
];

const CHROME_CANDIDATES = [
  process.env.HYPERFRAMES_CHROME_PATH || '',
  process.env.PUPPETEER_EXECUTABLE_PATH || '',
  process.env.CHROME_PATH || '',
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
].filter(Boolean);

const FONT_DIR_CANDIDATES = [
  process.env.HYPERFRAMES_FONT_DIR || '',
  '/usr/share/fonts/truetype/noto',
  '/usr/local/share/fonts',
].filter(Boolean);

function findPlaywrightChromeRecursive(): string | null {
  for (const base of ['/ms-playwright', path.join(os.homedir(), '.cache', 'ms-playwright')]) {
    if (!fs.existsSync(base)) continue;
    try {
      const entries = fs.readdirSync(base);
      for (const entry of entries) {
        if (!entry.includes('chromium') && !entry.includes('chrome')) continue;
        const p1 = path.join(base, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
        if (fs.existsSync(p1)) return p1;
        const p2 = path.join(base, entry, 'chrome-linux64', 'chrome');
        if (fs.existsSync(p2)) return p2;
        const p3 = path.join(base, entry, 'chrome-linux', 'chrome');
        if (fs.existsSync(p3)) return p3;
      }
    } catch {
      // ignore unreadable dirs
    }
  }
  return null;
}

let cachedAvailability: HyperframesAvailability | null = null;

export function getHyperframesAvailability(forceRefresh = false): HyperframesAvailability {
  if (cachedAvailability && !forceRefresh) return cachedAvailability;

  let chromePath: string | null = null;
  for (const candidate of CHROME_CANDIDATES) {
    try {
      if (fs.existsSync(candidate)) {
        chromePath = candidate;
        break;
      }
    } catch {
      // ignore
    }
  }
  if (!chromePath) {
    chromePath = findPlaywrightChromeRecursive();
  }

  const gsapCandidates = [
    path.resolve(process.cwd(), 'node_modules/gsap/dist/gsap.min.js'),
  ];
  const gsapPath = gsapCandidates.find((p) => fs.existsSync(p)) || null;

  let fontDir: string | null = null;
  let missingFonts: string[] = [...REQUIRED_FONT_FILES];
  for (const dir of FONT_DIR_CANDIDATES) {
    if (!fs.existsSync(dir)) continue;
    const missing = REQUIRED_FONT_FILES.filter((f) => !fs.existsSync(path.join(dir, f)));
    if (missing.length < missingFonts.length) {
      fontDir = dir;
      missingFonts = missing;
    }
    if (missing.length === 0) break;
  }

  const reasons: string[] = [];
  if (!chromePath) reasons.push('chromium_not_found');
  if (!gsapPath) reasons.push('gsap_bundle_not_found');
  if (!fontDir) reasons.push('devanagari_fonts_not_found');
  else if (missingFonts.length > 0) reasons.push(`devanagari_fonts_incomplete:${missingFonts.join('|')}`);

  cachedAvailability = {
    available: Boolean(chromePath && gsapPath && fontDir && missingFonts.length === 0),
    chromePath,
    gsapPath,
    fontDir,
    missingFonts,
    ...(reasons.length > 0 ? { reason: reasons.join(',') } : {}),
  };
  return cachedAvailability;
}

export function isHyperframesKaraokeCaptionsEnabled(): boolean {
  return process.env.MB_HYPERFRAMES_CAPTIONS === '1';
}

export function getHyperframesRuntimeSummary(
  forceRefresh = false,
  cacheDir?: string
): HyperframesRuntimeSummary {
  const avail = getHyperframesAvailability(forceRefresh);
  const availableMemoryMb = detectEffectiveMemoryMb();
  const karaokeCaptionsEnabled = isHyperframesKaraokeCaptionsEnabled();
  const cinema1080pQuality = resolveHyperframesRenderQualityDetailed({
    renderMode: 'cinema',
    width: 1920,
    height: 1080,
    availableMemoryMb,
  });
  const cinemaCadence = resolveHyperframesCadence({
    renderMode: 'cinema',
    availableMemoryMb,
  });
  const vp9Config = resolveHyperframesVp9Config(cinema1080pQuality.quality);
  return {
    ...avail,
    cache: getHyperframesCacheStats(cacheDir),
    versionTag: HYPERFRAMES_CACHE_VERSION,
    availableMemoryMb,
    karaokeCaptionsEnabled,
    cinema1080pQuality,
    cinemaCadence,
    vp9Config,
    capabilities: {
      gsapDataOverlays: avail.available,
      gsapOutroCard: avail.available,
      karaokeCaptionsEnabled: avail.available && karaokeCaptionsEnabled,
      karaokeCaptionsMode: avail.available && karaokeCaptionsEnabled ? 'hyperframes_vp9_alpha' : 'sharp_word_sync',
      softwareChromiumOnly: true,
      aiVideoInterpolation: false,
      overlayFpsCinema: cinemaCadence.overlayFps,
      overlayFpsFast: 15,
      containerFps: 30,
      cadenceStrategy: cinemaCadence.strategy,
      vp9Deadline: vp9Config.vp9Deadline,
      vp9CpuUsed: vp9Config.vp9CpuUsed,
    },
  };
}

export function createEmptyHyperframesStats(): HyperframesStats {
  return {
    attemptedClips: 0,
    renderedClips: 0,
    fallbackClips: 0,
    fallbackPercentage: 0,
    partialFallback: false,
    fullyFellBackToSharp: false,
    totalMs: 0,
    cacheHits: 0,
    retriedClips: 0,
    fallbackReasons: {},
    byKind: {},
    draftDowngradeReasons: [],
    karaokeCaptionsEnabled: isHyperframesKaraokeCaptionsEnabled(),
  };
}

export function finalizeHyperframesStats(
  stats: HyperframesStats,
  opts?: { requestedEngine?: 'hybrid_hyperframes' | 'sharp'; runtimeAvailable?: boolean }
): HyperframesStats {
  const rendered = Math.max(0, Math.floor(stats.renderedClips || 0));
  const fallback = Math.max(0, Math.floor(stats.fallbackClips || 0));
  const attempted = rendered + fallback;
  const fallbackPercentage = attempted > 0 ? Number(((fallback / attempted) * 100).toFixed(1)) : 0;
  const partialFallback = rendered > 0 && fallback > 0;
  const fullyFellBackToSharp = attempted > 0 && rendered === 0 && fallback > 0;
  const requestedEngine = opts?.requestedEngine ?? stats.requestedEngine;

  let effectiveEngine: EffectiveGraphicsEngine;
  if (requestedEngine === 'sharp') {
    effectiveEngine = 'sharp';
  } else if (opts?.runtimeAvailable === false) {
    effectiveEngine = 'sharp';
  } else if (fullyFellBackToSharp) {
    effectiveEngine = 'sharp';
  } else if (partialFallback) {
    effectiveEngine = 'hybrid_hyperframes_partial';
  } else if (rendered > 0) {
    effectiveEngine = 'hybrid_hyperframes';
  } else {
    effectiveEngine = 'sharp';
  }

  stats.attemptedClips = attempted;
  stats.renderedClips = rendered;
  stats.fallbackClips = fallback;
  stats.fallbackPercentage = fallbackPercentage;
  stats.partialFallback = partialFallback;
  stats.fullyFellBackToSharp = fullyFellBackToSharp;
  if (requestedEngine) stats.requestedEngine = requestedEngine;
  stats.effectiveEngine = effectiveEngine;
  return stats;
}

export function recordHyperframesStat(
  stats: HyperframesStats,
  kind: string,
  res: HyperframesRenderResult
): void {
  const bucket = stats.byKind[kind] || { ok: 0, fallback: 0, ms: 0 };
  bucket.ms += res.durationMs;
  stats.totalMs += res.durationMs;
  if (res.cached) {
    stats.cacheHits = (stats.cacheHits || 0) + 1;
  }
  if (typeof res.attempts === 'number' && res.attempts > 1) {
    stats.retriedClips = (stats.retriedClips || 0) + (res.attempts - 1);
  }
  if (res.ok) {
    stats.renderedClips += 1;
    bucket.ok += 1;
  } else {
    stats.fallbackClips += 1;
    bucket.fallback += 1;
    const reasonKey = normalizeFallbackReason(res.fallbackReason);
    if (!stats.fallbackReasons) stats.fallbackReasons = {};
    stats.fallbackReasons[reasonKey] = (stats.fallbackReasons[reasonKey] || 0) + 1;
  }
  stats.byKind[kind] = bucket;
  finalizeHyperframesStats(stats);
}

function readPositiveNumberFile(filePath: string): number | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (!raw || raw === 'max') return null;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

function readMemStatValueBytes(statPath: string, key: string): number {
  try {
    if (!fs.existsSync(statPath)) return 0;
    const text = fs.readFileSync(statPath, 'utf8');
    const re = new RegExp(`^${key}\\s+(\\d+)\\s*$`, 'm');
    const m = text.match(re);
    if (!m) return 0;
    const parsed = Number(m[1]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function readLinuxAvailableMemoryBytes(): number {
  try {
    if (fs.existsSync('/proc/meminfo')) {
      const meminfo = fs.readFileSync('/proc/meminfo', 'utf8');
      const availMatch = meminfo.match(/^MemAvailable:\s+(\d+)\s+kB\s*$/m);
      if (availMatch) {
        const kb = Number(availMatch[1]);
        if (Number.isFinite(kb) && kb > 0) {
          return Math.min(os.totalmem(), kb * 1024);
        }
      }
    }
  } catch {
    // fallback to os.freemem()
  }
  const free = os.freemem();
  return Number.isFinite(free) && free > 0 ? free : 0;
}

export function detectEffectiveMemoryMb(): number {
  let availBytes = readLinuxAvailableMemoryBytes();
  const totalBytes = os.totalmem();
  if (Number.isFinite(totalBytes) && totalBytes > 0) {
    availBytes = Math.min(availBytes, totalBytes);
  }

  // Respect cgroup v2 hard limit minus active consumption (current - reclaimable inactive_file)
  const v2Max = readPositiveNumberFile('/sys/fs/cgroup/memory.max');
  if (v2Max !== null && v2Max > 0 && v2Max < 1024 ** 5) {
    const v2Curr = readPositiveNumberFile('/sys/fs/cgroup/memory.current');
    if (v2Curr !== null) {
      const inactiveFile = readMemStatValueBytes('/sys/fs/cgroup/memory.stat', 'inactive_file');
      const activeUsed = Math.max(0, v2Curr - inactiveFile);
      availBytes = Math.min(availBytes, Math.max(0, v2Max - activeUsed));
    } else {
      availBytes = Math.min(availBytes, v2Max);
    }
  }

  // Respect cgroup v1 hard limit minus active consumption
  const v1Max = readPositiveNumberFile('/sys/fs/cgroup/memory/memory.limit_in_bytes');
  if (v1Max !== null && v1Max > 0 && v1Max < 1024 ** 5) {
    const v1Curr = readPositiveNumberFile('/sys/fs/cgroup/memory/memory.usage_in_bytes');
    if (v1Curr !== null) {
      const inactiveFile =
        readMemStatValueBytes('/sys/fs/cgroup/memory/memory.stat', 'total_inactive_file') ||
        readMemStatValueBytes('/sys/fs/cgroup/memory/memory.stat', 'inactive_file');
      const activeUsed = Math.max(0, v1Curr - inactiveFile);
      availBytes = Math.min(availBytes, Math.max(0, v1Max - activeUsed));
    } else {
      availBytes = Math.min(availBytes, v1Max);
    }
  }

  if (!Number.isFinite(availBytes) || availBytes <= 0) return 0;
  return Math.floor(availBytes / (1024 * 1024));
}

export const DEFAULT_HF_MIN_STANDARD_MEM_MB = 2560;

function resolveDefaultMinStandardMemMb(): number {
  const raw = process.env.HF_MIN_STANDARD_MEM_MB;
  if (raw === undefined || String(raw).trim() === '') return DEFAULT_HF_MIN_STANDARD_MEM_MB;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 512) return DEFAULT_HF_MIN_STANDARD_MEM_MB;
  return Math.floor(parsed);
}

export function resolveHyperframesRenderQualityDetailed(params: {
  renderMode: string;
  is720Cinema?: boolean;
  width: number;
  height: number;
  availableMemoryMb?: number;
  remainingBudgetMs?: number;
  minMemoryMb?: number;
  minBudgetMs?: number;
}): HyperframesQualityResolution {
  const mode = String(params.renderMode || '').trim().toLowerCase();
  const minMemMb = params.minMemoryMb === undefined ? resolveDefaultMinStandardMemMb() : params.minMemoryMb;
  const minBudgetMs = params.minBudgetMs === undefined ? 90_000 : params.minBudgetMs;
  const memMb =
    params.availableMemoryMb === undefined
      ? detectEffectiveMemoryMb()
      : params.availableMemoryMb;
  const safeMemMb = typeof memMb === 'number' && Number.isFinite(memMb) && memMb > 0 ? Math.floor(memMb) : 0;
  const isFull1080Plus =
    Number.isFinite(params.width) &&
    Number.isFinite(params.height) &&
    params.width > 0 &&
    params.height > 0 &&
    Math.max(params.width, params.height) >= 1920;
  const resolutionTier: '1080p_plus' | '720p_or_lower' = isFull1080Plus ? '1080p_plus' : '720p_or_lower';
  const requestedQuality: 'draft' | 'standard' =
    mode === 'cinema' && !params.is720Cinema && isFull1080Plus
      ? 'standard'
      : 'draft';
  const downgradeReasons: string[] = [];

  if (mode !== 'cinema' || params.is720Cinema) {
    downgradeReasons.push(`render_mode_not_cinema:${mode || 'unknown'}${params.is720Cinema ? '_720' : ''}`);
  }
  if (
    !Number.isFinite(params.width) ||
    !Number.isFinite(params.height) ||
    params.width <= 0 ||
    params.height <= 0
  ) {
    downgradeReasons.push('invalid_dimensions');
  } else if (!isFull1080Plus) {
    downgradeReasons.push(`resolution_below_1080p:${params.width}x${params.height}`);
  }

  if (!Number.isFinite(minMemMb) || minMemMb <= 0) {
    downgradeReasons.push('invalid_min_memory_threshold');
  } else if (safeMemMb <= 0 || safeMemMb < minMemMb) {
    downgradeReasons.push(`insufficient_memory:${safeMemMb}mb_below_${minMemMb}mb`);
  }

  if (!Number.isFinite(minBudgetMs) || minBudgetMs < 0) {
    downgradeReasons.push('invalid_min_budget_threshold');
  } else if (params.remainingBudgetMs !== undefined) {
    if (
      typeof params.remainingBudgetMs !== 'number' ||
      !Number.isFinite(params.remainingBudgetMs) ||
      params.remainingBudgetMs < minBudgetMs
    ) {
      const rem = Number.isFinite(params.remainingBudgetMs) ? Math.max(0, Math.round(params.remainingBudgetMs)) : 0;
      downgradeReasons.push(`insufficient_budget:${rem}ms_below_${minBudgetMs}ms`);
    }
  }

  const quality: 'draft' | 'standard' = downgradeReasons.length === 0 ? 'standard' : 'draft';
  const downgraded = requestedQuality === 'standard' && quality === 'draft';
  // Keep 1080p VP9 deadline=good / cpu-used=4 honestly labeled as fast-encode, not low-res preview draft
  const encodingProfile: HyperframesEncodingProfile =
    quality === 'standard'
      ? 'standard_balanced'
      : requestedQuality === 'standard'
        ? 'standard_fast_encode'
        : 'preview_draft';
  return {
    quality,
    requestedQuality,
    encodingProfile,
    resolutionTier,
    downgraded,
    downgradeReasons,
    availableMemoryMb: safeMemMb,
    minMemoryMb: minMemMb,
    remainingBudgetMs: params.remainingBudgetMs,
    minBudgetMs,
  };
}

export function resolveHyperframesRenderQuality(params: {
  renderMode: string;
  is720Cinema?: boolean;
  width: number;
  height: number;
  availableMemoryMb?: number;
  remainingBudgetMs?: number;
  minMemoryMb?: number;
  minBudgetMs?: number;
}): 'draft' | 'standard' {
  return resolveHyperframesRenderQualityDetailed(params).quality;
}

export function normalizeHyperframesActId(rawId?: string | null, fallback = ''): string {
  const trimmed = typeof rawId === 'string' ? rawId.trim() : rawId == null ? '' : String(rawId).trim();
  if (trimmed.length > 0) return trimmed;
  return typeof fallback === 'string' ? fallback.trim() : '';
}

export function allocatePerActHyperframesBudgets(params: {
  sceneActIds: string[];
  totalBudgetMs: number;
  outroReserveMs?: number;
}): ActBudgetPlan {
  const totalBudgetMs = Math.max(0, Math.floor(Number.isFinite(params.totalBudgetMs) ? params.totalBudgetMs : 0));
  const rawOutroReserve = params.outroReserveMs ?? 45_000;
  const outroReserveMs = Math.max(0, Math.min(totalBudgetMs, Math.floor(Number.isFinite(rawOutroReserve) ? rawOutroReserve : 45_000)));
  const scenePoolMs = Math.max(0, totalBudgetMs - outroReserveMs);
  const acts: Record<string, PerActBudgetEntry> = {};
  const actOrder: string[] = [];
  for (const rawId of params.sceneActIds) {
    const actId = normalizeHyperframesActId(rawId, 'act_1');
    if (!acts[actId]) {
      acts[actId] = { actId, sceneCount: 0, allocatedMs: 0, usedMs: 0, exhausted: scenePoolMs <= 0 };
      actOrder.push(actId);
    }
    acts[actId].sceneCount += 1;
  }

  const actCount = actOrder.length;
  const totalScenes = params.sceneActIds.length;
  if (actCount > 0 && totalScenes > 0 && scenePoolMs > 0) {
    const fairFloorMs = Math.min(
      Math.floor(scenePoolMs / actCount),
      Math.floor(scenePoolMs * 0.12)
    );
    const distributableMs = Math.max(0, scenePoolMs - fairFloorMs * actCount);
    let allocatedSum = 0;
    for (let idx = 0; idx < actCount; idx++) {
      const entry = acts[actOrder[idx]];
      const propShare = Math.floor((distributableMs * entry.sceneCount) / totalScenes);
      const alloc = fairFloorMs + propShare;
      entry.allocatedMs = alloc;
      entry.exhausted = alloc <= 0;
      allocatedSum += alloc;
    }
    // Give any rounding remainder (always < actCount ms) to the largest act without exceeding scenePoolMs
    const remainder = scenePoolMs - allocatedSum;
    if (remainder > 0) {
      let largest = acts[actOrder[0]];
      for (const actId of actOrder) {
        if (acts[actId].sceneCount > largest.sceneCount) largest = acts[actId];
      }
      largest.allocatedMs += remainder;
      largest.exhausted = largest.allocatedMs <= 0;
    }
  }

  return { totalBudgetMs, outroReserveMs, scenePoolMs, acts };
}

export function canRunActHyperframesWithinBudget(params: {
  graphicsEngine: string;
  aborted: boolean;
  hfElapsedMs: number;
  plan: ActBudgetPlan;
  actId: string;
}): boolean {
  if (
    !canRunHyperframesWithinBudget({
      graphicsEngine: params.graphicsEngine,
      aborted: params.aborted,
      hfElapsedMs: params.hfElapsedMs,
      budgetMs: params.plan.totalBudgetMs,
      reserveMs: params.plan.outroReserveMs,
    })
  ) {
    return false;
  }
  const normalizedActId = normalizeHyperframesActId(params.actId);
  if (!normalizedActId) return false;
  const entry = Object.prototype.hasOwnProperty.call(params.plan.acts, normalizedActId)
    ? params.plan.acts[normalizedActId]
    : undefined;
  if (!entry) return false;
  if (entry.allocatedMs <= 0 || entry.usedMs >= entry.allocatedMs) {
    entry.exhausted = true;
    return false;
  }
  return true;
}

export function recordActHyperframesUsage(
  plan: ActBudgetPlan,
  actId: string,
  durationMs: number
): void {
  const normalizedActId = normalizeHyperframesActId(actId);
  if (!normalizedActId) return;
  const entry = Object.prototype.hasOwnProperty.call(plan.acts, normalizedActId)
    ? plan.acts[normalizedActId]
    : undefined;
  if (!entry) return;
  entry.usedMs += Math.max(0, Math.round(Number.isFinite(durationMs) ? durationMs : 0));
  if (entry.usedMs >= entry.allocatedMs) {
    entry.exhausted = true;
  }
}

export function snapshotActBudgetsForStats(
  plan: ActBudgetPlan
): Record<string, { allocatedMs: number; usedMs: number; sceneCount: number; exhausted: boolean }> {
  const out: Record<string, { allocatedMs: number; usedMs: number; sceneCount: number; exhausted: boolean }> = {};
  for (const [actId, entry] of Object.entries(plan.acts)) {
    out[actId] = {
      allocatedMs: entry.allocatedMs,
      usedMs: entry.usedMs,
      sceneCount: entry.sceneCount,
      exhausted: entry.exhausted,
    };
  }
  return out;
}

export function canRunHyperframesWithinBudget(params: {
  graphicsEngine: string;
  aborted: boolean;
  hfElapsedMs: number;
  budgetMs: number;
  reserveMs?: number;
}): boolean {
  if (params.graphicsEngine !== 'hybrid_hyperframes') return false;
  if (params.aborted) return false;
  const effectiveBudget = Math.max(0, params.budgetMs - Math.max(0, params.reserveMs ?? 0));
  return params.hfElapsedMs < effectiveBudget;
}

// Strict process-wide single-worker semaphore so headless Chromium never OOMs a 5 GB container
let activeQueue: Promise<void> = Promise.resolve();
async function withSingleChromeLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prev = activeQueue;
  activeQueue = prev.then(() => gate, () => gate);
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

function linkOrCopyFile(src: string, dst: string): void {
  try {
    fs.linkSync(src, dst);
  } catch {
    fs.copyFileSync(src, dst);
  }
}

export async function renderHyperframesClip(params: {
  html: string;
  outputPath: string;
  format: 'webm' | 'mp4';
  fps?: number;
  quality?: 'draft' | 'standard' | 'high';
  maxRenderMs?: number;
  abortSignal?: AbortSignal;
  workRoot?: string;
  cache?: boolean;
  cacheDir?: string;
  retries?: number;
  minOutputBytes?: number;
}): Promise<HyperframesRenderResult> {
  const startedAt = Date.now();
  const avail = getHyperframesAvailability();
  if (!avail.available || !avail.chromePath || !avail.gsapPath) {
    return {
      ok: false,
      durationMs: Date.now() - startedAt,
      fallbackReason: avail.reason || 'hyperframes_unavailable',
      attempts: 0,
    };
  }
  if (params.abortSignal?.aborted) {
    return {
      ok: false,
      durationMs: Date.now() - startedAt,
      fallbackReason: 'aborted',
      attempts: 0,
    };
  }

  const defaultFps = params.format === 'webm'
    ? resolveHyperframesCadence({ renderMode: 'cinema' }).overlayFps
    : 30;
  const fps = Math.max(12, Math.min(60, Math.round(params.fps || defaultFps)));
  const defaultMaxMs = params.format === 'webm' ? 40_000 : 55_000;
  const maxRenderMs = Math.max(12_000, params.maxRenderMs ?? defaultMaxMs);
  const resolvedQuality =
    params.quality || (params.format === 'webm' ? 'draft' : 'standard');
  const vp9Cfg = resolveHyperframesVp9Config(resolvedQuality);
  const minOutputBytes = Math.max(512, params.minOutputBytes ?? 2_000);
  const useCache = isHyperframesCacheEnabled(params.cache);
  const cacheDir = resolveHyperframesCacheDir(params.cacheDir);
  const cacheKey = buildHyperframesCacheKey({
    html: params.html,
    format: params.format,
    fps,
    quality: resolvedQuality,
  });
  const cacheFilePath = path.join(cacheDir, `${cacheKey}.${params.format}`);

  if (useCache) {
    try {
      if (fs.existsSync(cacheFilePath) && fs.statSync(cacheFilePath).size >= minOutputBytes) {
        fs.mkdirSync(path.dirname(params.outputPath), { recursive: true });
        linkOrCopyFile(cacheFilePath, params.outputPath);
        const now = new Date();
        try {
          fs.utimesSync(cacheFilePath, now, now);
        } catch {
          // ignore utimes errors
        }
        return {
          ok: true,
          outputPath: params.outputPath,
          format: params.format,
          durationMs: Date.now() - startedAt,
          cached: true,
          cacheKey,
          attempts: 0,
        };
      }
    } catch {
      // fall through to live render on cache read failure
    }
  }

  const maxRetries = Math.max(0, Math.min(2, params.retries ?? 1));
  const workRoot = params.workRoot || path.dirname(params.outputPath);

  return withSingleChromeLock(async () => {
    cleanupStaleHyperframesProjects(workRoot);
    let lastReason = 'empty_output_file';
    let lastOutcome: RenderOutcome | undefined;
    let attemptsUsed = 0;

    for (let attempt = 1; attempt <= 1 + maxRetries; attempt++) {
      if (params.abortSignal?.aborted) {
        return {
          ok: false,
          durationMs: Date.now() - startedAt,
          fallbackReason: 'aborted',
          attempts: attemptsUsed,
          cacheKey,
        };
      }
      attemptsUsed = attempt;

      const projectDir = path.join(
        workRoot,
        `hf_proj_${crypto.randomBytes(5).toString('hex')}`
      );
      const fontsTargetDir = path.join(projectDir, 'fonts');
      const localAbort = new AbortController();
      const timer = setTimeout(() => {
        localAbort.abort(new Error(`hyperframes_timeout_${maxRenderMs}ms`));
      }, maxRenderMs);
      const onParentAbort = () => localAbort.abort(params.abortSignal?.reason);
      params.abortSignal?.addEventListener('abort', onParentAbort, { once: true });

      try {
        fs.mkdirSync(fontsTargetDir, { recursive: true });
        fs.writeFileSync(path.join(projectDir, 'index.html'), params.html, 'utf8');
        linkOrCopyFile(avail.gsapPath!, path.join(projectDir, 'gsap.min.js'));
        if (avail.fontDir) {
          for (const fontFile of REQUIRED_FONT_FILES) {
            const src = path.join(avail.fontDir, fontFile);
            if (fs.existsSync(src)) {
              linkOrCopyFile(src, path.join(fontsTargetDir, fontFile));
            }
          }
        }

        const producerConfig = resolveConfig({
          chromePath: avail.chromePath!,
          lowMemoryMode: true,
          browserGpuMode: 'software',
          disableGpu: true,
          concurrency: 1,
          forceScreenshot: true,
          enableStreamingEncode: true,
          vp9Deadline: vp9Cfg.vp9Deadline,
          vp9CpuUsed: vp9Cfg.vp9CpuUsed,
          browserTimeout: Math.min(28_000, maxRenderMs),
          protocolTimeout: Math.min(40_000, maxRenderMs),
          pageNavigationTimeout: Math.min(22_000, maxRenderMs),
          debug: false,
        });

        const logger = process.env.DEBUG_HYPERFRAMES === '1' ? defaultLogger : quietProducerLogger;

        const job = createRenderJob({
          fps,
          quality: resolvedQuality,
          format: params.format,
          workers: 1,
          maxRenderMs,
          strictness: 'best-effort',
          hdrMode: 'force-sdr',
          producerConfig,
          logger,
          ...(params.format === 'mp4' ? { crf: 20 } : {}),
        });

        await executeRenderJob(
          job,
          projectDir,
          params.outputPath,
          undefined,
          localAbort.signal
        );

        lastOutcome = job.outcome;
        if (fs.existsSync(params.outputPath) && fs.statSync(params.outputPath).size >= minOutputBytes) {
          if (useCache) {
            try {
              fs.mkdirSync(cacheDir, { recursive: true });
              const tmpCache = `${cacheFilePath}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
              fs.copyFileSync(params.outputPath, tmpCache);
              fs.renameSync(tmpCache, cacheFilePath);
              pruneHyperframesCache(cacheDir);
            } catch {
              // best-effort cache population
            }
          }
          return {
            ok: true,
            outputPath: params.outputPath,
            format: params.format,
            durationMs: Date.now() - startedAt,
            outcome: job.outcome,
            cached: false,
            cacheKey,
            attempts: attempt,
          };
        }
        lastReason = job.error || (fs.existsSync(params.outputPath) ? 'below_min_size' : 'empty_output_file');
      } catch (err) {
        lastReason = (err instanceof Error ? err.message : String(err)).slice(0, 200);
      } finally {
        clearTimeout(timer);
        params.abortSignal?.removeEventListener('abort', onParentAbort);
        try {
          fs.rmSync(projectDir, { recursive: true, force: true });
        } catch {
          // best-effort temp cleanup
        }
      }

      if (attempt > maxRetries || !shouldRetryHyperframesError(lastReason) || params.abortSignal?.aborted) {
        break;
      }
    }

    return {
      ok: false,
      durationMs: Date.now() - startedAt,
      outcome: lastOutcome,
      fallbackReason: lastReason,
      cached: false,
      cacheKey,
      attempts: attemptsUsed,
    };
  });
}

export function resolvePreferredGraphicsEngine(
  requested?: string | null
): 'hybrid_hyperframes' | 'sharp' {
  const raw = String(requested || process.env.MB_GRAPHICS_ENGINE || 'hybrid_hyperframes')
    .trim()
    .toLowerCase();
  if (raw === 'sharp' || raw === 'svg' || raw === 'legacy') return 'sharp';
  return getHyperframesAvailability().available ? 'hybrid_hyperframes' : 'sharp';
}
