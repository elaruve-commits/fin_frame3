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

export interface HyperframesStats {
  renderedClips: number;
  fallbackClips: number;
  totalMs: number;
  cacheHits: number;
  retriedClips: number;
  fallbackReasons: Record<string, number>;
  byKind: Record<string, { ok: number; fallback: number; ms: number }>;
  renderQuality?: 'draft' | 'standard';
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

export interface HyperframesRuntimeSummary extends HyperframesAvailability {
  cache: HyperframesCacheStats;
  versionTag: string;
}

export const HYPERFRAMES_CACHE_VERSION = 'hf_v2_phase3';
export const DEFAULT_HYPERFRAMES_CACHE_MAX_ENTRIES = 64;
export const DEFAULT_HYPERFRAMES_CACHE_MAX_BYTES = 256 * 1024 * 1024; // 256 MB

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
  return normalized === 'browser_disconnected';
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

export function getHyperframesRuntimeSummary(
  forceRefresh = false,
  cacheDir?: string
): HyperframesRuntimeSummary {
  const avail = getHyperframesAvailability(forceRefresh);
  return {
    ...avail,
    cache: getHyperframesCacheStats(cacheDir),
    versionTag: HYPERFRAMES_CACHE_VERSION,
  };
}

export function createEmptyHyperframesStats(): HyperframesStats {
  return {
    renderedClips: 0,
    fallbackClips: 0,
    totalMs: 0,
    cacheHits: 0,
    retriedClips: 0,
    fallbackReasons: {},
    byKind: {},
  };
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
}

export function detectEffectiveMemoryMb(): number {
  let bytes = os.totalmem();
  const cgroupFiles = [
    '/sys/fs/cgroup/memory.max',
    '/sys/fs/cgroup/memory/memory.limit_in_bytes',
  ];
  for (const fp of cgroupFiles) {
    try {
      if (!fs.existsSync(fp)) continue;
      const raw = fs.readFileSync(fp, 'utf8').trim();
      if (!raw || raw === 'max') continue;
      const parsed = Number(raw);
      // Ignore kernel "unlimited" sentinel values (> 1 PiB)
      if (Number.isFinite(parsed) && parsed > 0 && parsed < 1024 ** 5) {
        bytes = Math.min(bytes, parsed);
      }
    } catch {
      // ignore unreadable cgroup file
    }
  }
  return Math.max(0, Math.floor(bytes / (1024 * 1024)));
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
  const mode = String(params.renderMode || '').trim().toLowerCase();
  if (mode !== 'cinema' || params.is720Cinema) return 'draft';
  if (Math.max(params.width || 0, params.height || 0) < 1920) return 'draft';
  const memMb = typeof params.availableMemoryMb === 'number'
    ? params.availableMemoryMb
    : detectEffectiveMemoryMb();
  const minMemMb = params.minMemoryMb ?? 3072;
  if (memMb < minMemMb) return 'draft';
  const minBudgetMs = params.minBudgetMs ?? 90_000;
  if (typeof params.remainingBudgetMs === 'number' && params.remainingBudgetMs < minBudgetMs) {
    return 'draft';
  }
  return 'standard';
}

export function allocatePerActHyperframesBudgets(params: {
  sceneActIds: string[];
  totalBudgetMs: number;
  outroReserveMs?: number;
}): ActBudgetPlan {
  const totalBudgetMs = Math.max(0, Math.floor(Number.isFinite(params.totalBudgetMs) ? params.totalBudgetMs : 0));
  const outroReserveMs = Math.max(0, Math.min(totalBudgetMs, Math.floor(params.outroReserveMs ?? 45_000)));
  const scenePoolMs = Math.max(0, totalBudgetMs - outroReserveMs);
  const acts: Record<string, PerActBudgetEntry> = {};
  const actOrder: string[] = [];
  for (const rawId of params.sceneActIds) {
    const actId = String(rawId || 'act_1').trim() || 'act_1';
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
  const entry = params.plan.acts[params.actId];
  if (!entry) return true;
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
  const entry = plan.acts[actId];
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

  const fps = Math.max(12, Math.min(60, Math.round(params.fps || (params.format === 'webm' ? 20 : 24))));
  const defaultMaxMs = params.format === 'webm' ? 35_000 : 50_000;
  const maxRenderMs = Math.max(12_000, params.maxRenderMs ?? defaultMaxMs);
  const resolvedQuality =
    params.quality || (params.format === 'webm' ? 'draft' : 'standard');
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

  const maxRetries = Math.max(0, Math.min(2, params.retries ?? 0));
  const workRoot = params.workRoot || path.dirname(params.outputPath);

  return withSingleChromeLock(async () => {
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
          vp9Deadline: 'realtime',
          vp9CpuUsed: 8,
          browserTimeout: Math.min(25_000, maxRenderMs),
          protocolTimeout: Math.min(35_000, maxRenderMs),
          pageNavigationTimeout: Math.min(20_000, maxRenderMs),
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
