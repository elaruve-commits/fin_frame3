import type { AppDb } from '../db/app_db';
import { DOC_RENDER_TEMPLATE_MAP } from '../../shared/docRenderTemplates';
import { THUMBNAIL_STYLE_MAP } from '../../shared/thumbnailStyles52';

export interface CrossVideoDiversityDimensionReport {
  dimension: 'template' | 'frame_mode' | 'music_bgm' | 'transition' | 'thumbnail_style' | 'opening' | 'outro' | 'motion_profile';
  candidateValue: string;
  recentOccurrences: number;
  windowSize: number;
  repeatedImmediately: boolean;
  penaltyPoints: number;
  note: string;
}

export interface CrossVideoDiversityReport {
  diversityScore: number; // 0..100 (higher = more diverse)
  passed: boolean;
  historyWindowCount: number;
  hardCollisions: string[];
  warnings: string[];
  dimensions: CrossVideoDiversityDimensionReport[];
}

export interface EpisodeCreativeBundleCandidate {
  templateId: string;
  frameMode?: string | null;
  motionProfile: string;
  openingType: string;
  outroVariant?: string | null;
  bgmTrackId?: string | null;
  transitionSignature?: string | null;
  thumbnailStyleId?: string | null;
}

function jaccardSet(a: string[], b: string[]): number {
  const sa = new Set(a.map((x) => x.trim().toLowerCase()).filter(Boolean));
  const sb = new Set(b.map((x) => x.trim().toLowerCase()).filter(Boolean));
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const k of sa) if (sb.has(k)) inter++;
  const union = sa.size + sb.size - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Evaluates a candidate episode creative bundle against historical production data
 * (`mb_render_manifest`, `render_jobs`, `thumbnail_history`) across all 8 creative axes:
 * composition, frame mode, music, transitions, thumbnails, openings, outro, and motion.
 */
export async function evaluateCrossVideoDiversity(
  db: AppDb,
  candidate: EpisodeCreativeBundleCandidate,
  options?: { historyLimit?: number; excludeJobId?: string }
): Promise<CrossVideoDiversityReport> {
  const historyLimit = Math.max(5, Math.min(30, options?.historyLimit ?? 15));
  const manifestRows = await db
    .all<Record<string, unknown>>(
      `SELECT job_id, template_id, motion_profile, opening_type, bgm_track_id,
              transition_signature, thumbnail_style_id, outro_variant
       FROM mb_render_manifest
       WHERE status IN ('COMPLETED', 'RUNNING', 'QUEUED')
         ${options?.excludeJobId ? 'AND job_id <> ?' : ''}
       ORDER BY id DESC LIMIT ?`,
      ...(options?.excludeJobId ? [options.excludeJobId, historyLimit] : [historyLimit])
    )
    .catch(() => []);

  const thumbRows = await db
    .all<{ style_id: string }>(
      `SELECT style_id FROM mb_thumbnail_history ORDER BY id DESC LIMIT ?`,
      historyLimit
    )
    .catch(() => []);

  const history = manifestRows.map((r) => ({
    templateId: String(r.template_id || ''),
    frameMode: DOC_RENDER_TEMPLATE_MAP[String(r.template_id || '')]?.frameMode || '',
    motionProfile: String(r.motion_profile || ''),
    openingType: String(r.opening_type || ''),
    bgmTrackId: String(r.bgm_track_id || ''),
    transitionSig: String(r.transition_signature || ''),
    thumbnailStyleId: String(r.thumbnail_style_id || ''),
    outroVariant: String(r.outro_variant || ''),
  }));

  const candTemplate = DOC_RENDER_TEMPLATE_MAP[candidate.templateId];
  const candFrameMode = candidate.frameMode || candTemplate?.frameMode || 'unknown';
  const candTransitions = String(candidate.transitionSignature || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const candThumb = String(candidate.thumbnailStyleId || '').trim();

  const dimensions: CrossVideoDiversityDimensionReport[] = [];
  const hardCollisions: string[] = [];
  const warnings: string[] = [];
  let totalPenalty = 0;

  const inspectAxis = (
    dimension: CrossVideoDiversityDimensionReport['dimension'],
    candVal: string,
    histVals: string[],
    immediatePenalty: number,
    windowPenaltyEach: number,
    allowImmediateHardCollision: boolean
  ) => {
    const cleanCand = candVal.trim();
    if (!cleanCand) return;
    const validHist = histVals.filter(Boolean);
    const immediate = validHist[0] === cleanCand;
    const occurrences = validHist.filter((v) => v === cleanCand).length;
    const penalty = (immediate ? immediatePenalty : 0) + occurrences * windowPenaltyEach;
    totalPenalty += penalty;
    let note = 'Distinct within recent window';
    if (immediate) {
      note = `Back-to-back repeat with most recent production ("${cleanCand}")`;
      if (allowImmediateHardCollision) {
        hardCollisions.push(`${dimension}: immediate repeat "${cleanCand}"`);
      } else {
        warnings.push(`${dimension}: repeated immediately ("${cleanCand}")`);
      }
    } else if (occurrences >= 2) {
      note = `Appeared ${occurrences}x in last ${validHist.length} productions`;
      warnings.push(`${dimension}: high frequency "${cleanCand}" (${occurrences}/${validHist.length})`);
    }
    dimensions.push({
      dimension,
      candidateValue: cleanCand,
      recentOccurrences: occurrences,
      windowSize: validHist.length,
      repeatedImmediately: immediate,
      penaltyPoints: penalty,
      note,
    });
  };

  inspectAxis(
    'template',
    candidate.templateId,
    history.map((h) => h.templateId),
    24,
    6,
    history.length >= 2
  );
  inspectAxis(
    'frame_mode',
    candFrameMode,
    history.map((h) => h.frameMode),
    12,
    2,
    false
  );
  inspectAxis(
    'motion_profile',
    candidate.motionProfile,
    history.map((h) => h.motionProfile),
    16,
    4,
    false
  );
  inspectAxis(
    'opening',
    candidate.openingType,
    history.map((h) => h.openingType),
    18,
    5,
    history.length >= 3
  );
  if (candidate.outroVariant) {
    inspectAxis(
      'outro',
      candidate.outroVariant,
      history.map((h) => h.outroVariant),
      10,
      3,
      false
    );
  }
  if (candidate.bgmTrackId && candidate.bgmTrackId !== 'voice_only' && candidate.bgmTrackId !== 'disabled') {
    const isSynthetic = candidate.bgmTrackId === 'synthetic_ambient';
    inspectAxis(
      'music_bgm',
      candidate.bgmTrackId,
      history.map((h) => h.bgmTrackId),
      isSynthetic ? 6 : 18,
      isSynthetic ? 2 : 5,
      !isSynthetic && history.length >= 3
    );
  }
  if (candThumb) {
    const recentThumbStyles = [
      ...history.map((h) => h.thumbnailStyleId).filter(Boolean),
      ...thumbRows.map((r) => String(r.style_id || '')).filter(Boolean),
    ].slice(0, historyLimit);
    inspectAxis('thumbnail_style', candThumb, recentThumbStyles, 22, 6, recentThumbStyles.length >= 3);
    const spec = THUMBNAIL_STYLE_MAP[candThumb];
    if (spec && recentThumbStyles.length >= 2) {
      const recentFamilies = recentThumbStyles.slice(0, 2).map((s) => THUMBNAIL_STYLE_MAP[s]?.family);
      if (recentFamilies[0] === spec.family && recentFamilies[1] === spec.family) {
        totalPenalty += 10;
        warnings.push(`thumbnail_family: "${spec.family}" used 3x consecutively`);
      }
    }
  }

  // Transition cycle Jaccard overlap against most recent 3 renders
  const recentTransSigs = history.slice(0, 3).map((h) => h.transitionSig).filter(Boolean);
  if (candTransitions.length > 0 && recentTransSigs.length > 0) {
    let maxTransSim = 0;
    for (const sig of recentTransSigs) {
      const sim = jaccardSet(
        candTransitions,
        sig.split(',').map((s) => s.trim())
      );
      if (sim > maxTransSim) maxTransSim = sim;
    }
    const transPenalty = maxTransSim >= 0.85 ? 12 : maxTransSim >= 0.65 ? 5 : 0;
    totalPenalty += transPenalty;
    dimensions.push({
      dimension: 'transition',
      candidateValue: candTransitions.slice(0, 4).join(','),
      recentOccurrences: maxTransSim >= 0.85 ? 1 : 0,
      windowSize: recentTransSigs.length,
      repeatedImmediately: maxTransSim >= 0.9,
      penaltyPoints: transPenalty,
      note: `Max transition Jaccard similarity vs recent 3 renders = ${(maxTransSim * 100).toFixed(0)}%`,
    });
    if (maxTransSim >= 0.9) {
      warnings.push(`Transition pattern nearly identical (${(maxTransSim * 100).toFixed(0)}%) to recent episode`);
    }
  }

  const diversityScore = Math.max(0, Math.min(100, Math.round(100 - totalPenalty)));
  return {
    diversityScore,
    passed: hardCollisions.length === 0 && diversityScore >= 55,
    historyWindowCount: history.length,
    hardCollisions,
    warnings,
    dimensions,
  };
}
