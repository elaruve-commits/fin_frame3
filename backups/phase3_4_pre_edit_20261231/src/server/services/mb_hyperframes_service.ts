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
}

export interface HyperframesStats {
  renderedClips: number;
  fallbackClips: number;
  totalMs: number;
  byKind: Record<string, { ok: number; fallback: number; ms: number }>;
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

export function createEmptyHyperframesStats(): HyperframesStats {
  return { renderedClips: 0, fallbackClips: 0, totalMs: 0, byKind: {} };
}

export function recordHyperframesStat(
  stats: HyperframesStats,
  kind: string,
  res: HyperframesRenderResult
): void {
  const bucket = stats.byKind[kind] || { ok: 0, fallback: 0, ms: 0 };
  bucket.ms += res.durationMs;
  stats.totalMs += res.durationMs;
  if (res.ok) {
    stats.renderedClips += 1;
    bucket.ok += 1;
  } else {
    stats.fallbackClips += 1;
    bucket.fallback += 1;
  }
  stats.byKind[kind] = bucket;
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
}): Promise<HyperframesRenderResult> {
  const startedAt = Date.now();
  const avail = getHyperframesAvailability();
  if (!avail.available || !avail.chromePath || !avail.gsapPath) {
    return {
      ok: false,
      durationMs: Date.now() - startedAt,
      fallbackReason: avail.reason || 'hyperframes_unavailable',
    };
  }
  if (params.abortSignal?.aborted) {
    return {
      ok: false,
      durationMs: Date.now() - startedAt,
      fallbackReason: 'aborted',
    };
  }

  const fps = Math.max(12, Math.min(60, Math.round(params.fps || (params.format === 'webm' ? 20 : 24))));
  const defaultMaxMs = params.format === 'webm' ? 35_000 : 50_000;
  const maxRenderMs = Math.max(12_000, params.maxRenderMs ?? defaultMaxMs);
  const workRoot = params.workRoot || path.dirname(params.outputPath);
  const projectDir = path.join(
    workRoot,
    `hf_proj_${crypto.randomBytes(5).toString('hex')}`
  );
  const fontsTargetDir = path.join(projectDir, 'fonts');

  return withSingleChromeLock(async () => {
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

      const resolvedQuality =
        params.quality || (params.format === 'webm' ? 'draft' : 'standard');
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

      if (fs.existsSync(params.outputPath) && fs.statSync(params.outputPath).size > 2_000) {
        return {
          ok: true,
          outputPath: params.outputPath,
          format: params.format,
          durationMs: Date.now() - startedAt,
          outcome: job.outcome,
        };
      }
      return {
        ok: false,
        durationMs: Date.now() - startedAt,
        fallbackReason: job.error || 'empty_output_file',
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        durationMs: Date.now() - startedAt,
        fallbackReason: msg.slice(0, 200),
      };
    } finally {
      clearTimeout(timer);
      params.abortSignal?.removeEventListener('abort', onParentAbort);
      try {
        fs.rmSync(projectDir, { recursive: true, force: true });
      } catch {
        // best-effort temp cleanup
      }
    }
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
