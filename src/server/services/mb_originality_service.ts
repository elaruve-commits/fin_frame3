import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import type { AppDb } from '../db/app_db';
import type { MBScriptBlueprint } from '../../shared/mbRahasyaTypes';
import { computeImageDHash, hammingDistanceHex } from './mb_image_quality';

const execFileAsync = promisify(execFile);

export interface OriginalityFlag {
  severity: 'info' | 'warning' | 'high';
  dimension:
    | 'imagery'
    | 'keyframes'
    | 'thumbnails'
    | 'templates'
    | 'transitions'
    | 'narration_structure'
    | 'backgrounds';
  comparedScriptId: number | null;
  comparedTitle: string;
  similarityScore: number; // 0..100
  message: string;
}

export interface OriginalityAssessmentReport {
  originalityScore: number; // 0..100 (higher = more original)
  status: 'distinctive' | 'review_recommended' | 'high_similarity';
  comparedEpisodesCount: number;
  keyframesAnalyzed: number;
  dimensions: {
    imagery: number;
    keyframes: number;
    thumbnails: number;
    templates: number;
    transitions: number;
    narrationStructure: number;
    backgrounds: number;
  };
  flags: OriginalityFlag[];
  recommendations: string[];
}

function tokenizeNormalized(text: string): Set<string> {
  const tokens = String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  return new Set(tokens);
}

export function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const item of a) {
    if (b.has(item)) inter++;
  }
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

function buildNarrationStructureSignature(blueprint: MBScriptBlueprint): {
  openingTokens: Set<string>;
  roleSequence: string;
  avgWordsPerScene: number;
} {
  const scenes = blueprint.scenes || [];
  const opening = scenes[0]?.narrationLine || blueprint.hooks?.[0]?.spokenLine || '';
  const roleSequence = scenes.map((s) => String(s.role || 'setup')).join('>');
  const totalWords = scenes.reduce(
    (sum, s) => sum + String(s.narrationLine || '').split(/\s+/).filter(Boolean).length,
    0
  );
  return {
    openingTokens: tokenizeNormalized(opening.slice(0, 220)),
    roleSequence,
    avgWordsPerScene: scenes.length > 0 ? Math.round(totalWords / scenes.length) : 0,
  };
}

/**
 * Extracts up to 3 representative keyframes (15%, 45%, 75%) from a rendered MP4 and computes dHashes.
 */
export async function computeVideoKeyframeDHashes(mp4Path: string): Promise<string[]> {
  if (!mp4Path || !fs.existsSync(mp4Path)) return [];
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orig_kf_'));
  const hashes: string[] = [];
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', mp4Path],
      { timeout: 10_000 }
    );
    const dur = Number(String(stdout || '').trim());
    if (!Number.isFinite(dur) || dur < 1.5) return [];

    for (const frac of [0.15, 0.45, 0.75]) {
      const ts = Math.max(0.2, Math.min(dur - 0.2, dur * frac)).toFixed(2);
      const outPng = path.join(tmpDir, `kf_${Math.round(frac * 100)}.png`);
      await execFileAsync(
        'ffmpeg',
        ['-y', '-v', 'error', '-ss', ts, '-i', mp4Path, '-frames:v', '1', '-vf', 'scale=320:-2', outPng],
        { timeout: 15_000 }
      );
      if (fs.existsSync(outPng)) {
        hashes.push(await computeImageDHash(outPng));
      }
    }
  } catch {
    // Non-fatal: keyframe hashing falls back gracefully if video is unreadable
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  return hashes;
}

/**
 * Cross-episode originality assessment across imagery, keyframes, thumbnails,
 * templates, transitions, narration structure, and background prompt similarity.
 */
export async function assessCrossEpisodeOriginality(params: {
  db: AppDb;
  scriptId: number;
  blueprint: MBScriptBlueprint;
  currentTemplateId?: string | null;
  currentMotionProfile?: string | null;
  currentTransitions?: string[];
  currentMp4Path?: string | null;
  lookbackLimit?: number;
}): Promise<OriginalityAssessmentReport> {
  const { db, scriptId, blueprint } = params;
  const limit = Math.max(5, Math.min(30, params.lookbackLimit ?? 15));
  const flags: OriginalityFlag[] = [];
  const recommendations = new Set<string>();

  let otherScripts: Array<{ id: number; title: string; script_json: unknown }> = [];
  try {
    otherScripts = await db.all<{ id: number; title: string; script_json: unknown }>(
      `SELECT id, title, script_json FROM mb_scripts WHERE id <> ? ORDER BY updated_at DESC LIMIT ?`,
      scriptId,
      limit
    );
  } catch {
    otherScripts = [];
  }

  const curPromptTokens = tokenizeNormalized(
    (blueprint.scenes || [])
      .map((s) => `${s.imagePrompt || ''} ${s.secondaryImagePrompt || ''}`)
      .join(' ')
  );
  const curNarration = buildNarrationStructureSignature(blueprint);
  const curTransitionsSet = new Set(
    (params.currentTransitions && params.currentTransitions.length > 0
      ? params.currentTransitions
      : (blueprint.scenes || []).map((s) => s.transition || 'dissolve')
    ).filter(Boolean)
  );

  // 1) Collect current story image asset keys & perceptual hashes
  const curAssetKeys = new Set<string>();
  const curImageHashes: string[] = [];
  try {
    const curAssets = await db.all<{ asset_key: string; file_path: string }>(
      `SELECT asset_key, file_path FROM mb_visual_assets WHERE script_id = ? LIMIT 24`,
      scriptId
    );
    for (const a of curAssets) {
      if (a.asset_key) curAssetKeys.add(a.asset_key);
      const abs = path.isAbsolute(a.file_path) ? a.file_path : path.resolve(process.cwd(), a.file_path);
      if (fs.existsSync(abs)) {
        try {
          curImageHashes.push(await computeImageDHash(abs));
        } catch {
          // ignore unreadable asset
        }
      }
    }
  } catch {
    // ignore missing table
  }

  // Track max similarity per dimension (0..100, where 0 = completely original)
  let maxBgSim = 0;
  let maxNarrSim = 0;
  let maxTransSim = 0;
  let maxImgSim = 0;

  for (const other of otherScripts) {
    let otherBp: MBScriptBlueprint | null = null;
    try {
      otherBp =
        typeof other.script_json === 'string'
          ? (JSON.parse(other.script_json) as MBScriptBlueprint)
          : (other.script_json as MBScriptBlueprint);
    } catch {
      continue;
    }
    if (!otherBp) continue;

    // Backgrounds / prompt composition Jaccard
    const otherPromptTokens = tokenizeNormalized(
      (otherBp.scenes || [])
        .map((s) => `${s.imagePrompt || ''} ${s.secondaryImagePrompt || ''}`)
        .join(' ')
    );
    const bgSimPct = Math.round(jaccardSimilarity(curPromptTokens, otherPromptTokens) * 100);
    if (bgSimPct > maxBgSim) maxBgSim = bgSimPct;
    if (bgSimPct >= 48) {
      flags.push({
        severity: bgSimPct >= 68 ? 'high' : 'warning',
        dimension: 'backgrounds',
        comparedScriptId: Number(other.id),
        comparedTitle: String(other.title || `Story #${other.id}`),
        similarityScore: bgSimPct,
        message: `Scene background/prompt overlap is ${bgSimPct}% with "${other.title}".`,
      });
      recommendations.add('Introduce distinct locations, lighting presets, or camera angles in scene visual prompts.');
    }

    // Narration structure similarity
    const otherNarr = buildNarrationStructureSignature(otherBp);
    const openingSim = jaccardSimilarity(curNarration.openingTokens, otherNarr.openingTokens);
    const roleMatch = curNarration.roleSequence && curNarration.roleSequence === otherNarr.roleSequence ? 0.35 : 0;
    const narrSimPct = Math.min(100, Math.round((openingSim * 0.65 + roleMatch) * 100));
    if (narrSimPct > maxNarrSim) maxNarrSim = narrSimPct;
    if (narrSimPct >= 55) {
      flags.push({
        severity: narrSimPct >= 75 ? 'high' : 'warning',
        dimension: 'narration_structure',
        comparedScriptId: Number(other.id),
        comparedTitle: String(other.title || `Story #${other.id}`),
        similarityScore: narrSimPct,
        message: `Narration structure/opening resembles "${other.title}" (${narrSimPct}%).`,
      });
      recommendations.add('Vary opening hook framing (e.g., cold-open question vs timeline stamp vs shock figure).');
    }

    // Transition overlap
    const otherTransSet = new Set((otherBp.scenes || []).map((s) => s.transition || 'dissolve').filter(Boolean));
    const transSimPct = Math.round(jaccardSimilarity(curTransitionsSet, otherTransSet) * 100);
    if (transSimPct > maxTransSim) maxTransSim = transSimPct;
  }

  // 2) Compare rendered imagery dHashes + shared asset keys across episodes
  if (curImageHashes.length > 0 || curAssetKeys.size > 0) {
    try {
      const otherAssets = await db.all<{ script_id: number; asset_key: string; file_path: string }>(
        `SELECT script_id, asset_key, file_path FROM mb_visual_assets WHERE script_id IS NOT NULL AND script_id <> ? LIMIT 60`,
        scriptId
      );
      let sharedKeyHits = 0;
      let perceptualHits = 0;
      const sampleHashes = curImageHashes.slice(0, 8);
      for (const oa of otherAssets) {
        if (oa.asset_key && curAssetKeys.has(oa.asset_key)) {
          sharedKeyHits++;
        }
        if (sampleHashes.length > 0) {
          const abs = path.isAbsolute(oa.file_path) ? oa.file_path : path.resolve(process.cwd(), oa.file_path);
          if (fs.existsSync(abs)) {
            try {
              const oh = await computeImageDHash(abs);
              if (sampleHashes.some((ch) => hammingDistanceHex(ch, oh) <= 7)) {
                perceptualHits++;
              }
            } catch {
              // ignore
            }
          }
        }
      }
      const denom = Math.max(1, curAssetKeys.size || sampleHashes.length);
      maxImgSim = Math.min(100, Math.round(((sharedKeyHits + perceptualHits) / denom) * 100));
      if (maxImgSim >= 30) {
        flags.push({
          severity: maxImgSim >= 60 ? 'high' : 'warning',
          dimension: 'imagery',
          comparedScriptId: null,
          comparedTitle: 'Recent episodes',
          similarityScore: maxImgSim,
          message: `${sharedKeyHits} shared asset key(s) and ${perceptualHits} perceptually similar image(s) found across other episodes.`,
        });
        recommendations.add('Generate fresh story-specific Shot A/B images instead of reusing cross-episode plates.');
      }
    } catch {
      // ignore missing table
    }
  }

  // 3) Compare template repeats via recent render_jobs
  let maxTplSim = 0;
  if (params.currentTemplateId) {
    try {
      const recentJobs = await db.all<{ script_id: number; template_id: string | null }>(
        `SELECT script_id, template_id FROM render_jobs WHERE script_id <> ? AND status = 'COMPLETED' ORDER BY created_at DESC LIMIT 10`,
        scriptId
      );
      const hits = recentJobs.filter((j) => j.template_id && j.template_id === params.currentTemplateId).length;
      if (recentJobs.length > 0) {
        maxTplSim = Math.round((hits / recentJobs.length) * 100);
        if (hits >= 2) {
          flags.push({
            severity: hits >= 4 ? 'high' : 'warning',
            dimension: 'templates',
            comparedScriptId: null,
            comparedTitle: 'Recent completed renders',
            similarityScore: maxTplSim,
            message: `Template "${params.currentTemplateId}" appeared in ${hits}/${recentJobs.length} recent episodes.`,
          });
          recommendations.add('Switch to a lower-cooldown template family to keep consecutive uploads visually distinct.');
        }
      }
    } catch {
      // ignore
    }
  }

  // 4) Compare thumbnail fingerprints from thumbnail_history
  let maxThumbSim = 0;
  try {
    const curThumb = await db.get<{ dhash_64: string; phash_64: string }>(
      `SELECT dhash_64, phash_64 FROM thumbnail_history WHERE script_id = ? ORDER BY created_at DESC LIMIT 1`,
      scriptId
    );
    if (curThumb?.dhash_64) {
      const otherThumbs = await db.all<{ script_id: number | null; headline: string; dhash_64: string; phash_64: string }>(
        `SELECT script_id, headline, dhash_64, phash_64 FROM thumbnail_history WHERE (script_id IS NULL OR script_id <> ?) ORDER BY created_at DESC LIMIT 20`,
        scriptId
      );
      for (const ot of otherThumbs) {
        const dDist = hammingDistanceHex(curThumb.dhash_64, ot.dhash_64);
        const pDist = hammingDistanceHex(curThumb.phash_64, ot.phash_64);
        const simPct = Math.round((1 - Math.min(dDist, pDist) / 64) * 100);
        if (simPct > maxThumbSim) maxThumbSim = simPct;
        if (dDist <= 10 || pDist <= 10) {
          flags.push({
            severity: 'high',
            dimension: 'thumbnails',
            comparedScriptId: ot.script_id ? Number(ot.script_id) : null,
            comparedTitle: ot.headline || 'Previous thumbnail',
            similarityScore: simPct,
            message: `Thumbnail fingerprint closely matches "${ot.headline}" (dHash dist=${dDist}, pHash dist=${pDist}).`,
          });
          recommendations.add('Regenerate thumbnail using a different layout family and color palette.');
          break;
        }
      }
    }
  } catch {
    // ignore missing table
  }

  // 5) Representative MP4 keyframe hashing (when rendered video exists)
  let maxKfSim = 0;
  let keyframesAnalyzed = 0;
  if (params.currentMp4Path && fs.existsSync(params.currentMp4Path)) {
    const curKfs = await computeVideoKeyframeDHashes(params.currentMp4Path);
    keyframesAnalyzed = curKfs.length;
    if (curKfs.length > 0 && curImageHashes.length > 0) {
      // Measure internal keyframe self-repetition (frozen/repeated visuals across episode)
      let selfDup = 0;
      for (let i = 0; i < curKfs.length; i++) {
        for (let j = i + 1; j < curKfs.length; j++) {
          if (hammingDistanceHex(curKfs[i], curKfs[j]) <= 6) selfDup++;
        }
      }
      if (selfDup > 0) {
        maxKfSim = Math.min(100, selfDup * 35);
        flags.push({
          severity: selfDup >= 2 ? 'high' : 'warning',
          dimension: 'keyframes',
          comparedScriptId: scriptId,
          comparedTitle: 'Self-episode keyframes',
          similarityScore: maxKfSim,
          message: `Representative keyframes at 15%/45%/75% show ${selfDup} visually repetitive frame pair(s).`,
        });
        recommendations.add('Diversify mid-episode B-roll/camera framing to break repetitive visual rhythm.');
      }
    }
  }

  const dimensions = {
    imagery: Math.max(0, 100 - maxImgSim),
    keyframes: Math.max(0, 100 - maxKfSim),
    thumbnails: Math.max(0, 100 - maxThumbSim),
    templates: Math.max(0, 100 - maxTplSim),
    transitions: Math.max(0, 100 - Math.round(maxTransSim * 0.45)),
    narrationStructure: Math.max(0, 100 - maxNarrSim),
    backgrounds: Math.max(0, 100 - maxBgSim),
  };

  const originalityScore = Math.round(
    dimensions.imagery * 0.24 +
      dimensions.thumbnails * 0.18 +
      dimensions.backgrounds * 0.18 +
      dimensions.narrationStructure * 0.16 +
      dimensions.templates * 0.10 +
      dimensions.keyframes * 0.08 +
      dimensions.transitions * 0.06
  );

  const hasHigh = flags.some((f) => f.severity === 'high');
  const status: OriginalityAssessmentReport['status'] =
    hasHigh || originalityScore < 60
      ? 'high_similarity'
      : originalityScore < 80 || flags.some((f) => f.severity === 'warning')
        ? 'review_recommended'
        : 'distinctive';

  if (recommendations.size === 0 && flags.length === 0) {
    recommendations.add('Episode creative fingerprint is well differentiated against recent stories.');
  }

  return {
    originalityScore: Math.max(0, Math.min(100, originalityScore)),
    status,
    comparedEpisodesCount: otherScripts.length,
    keyframesAnalyzed,
    dimensions,
    flags,
    recommendations: Array.from(recommendations),
  };
}
