import type { MBScriptBlueprint } from '../../shared/mbRahasyaTypes';
import type { StoryCreativeDirection } from '../services/mb_creative_director';

/**
 * Optional external Image-to-Video (I2V) cinematic motion integration contract.
 *
 * IMPORTANT:
 * - Strictly separate from HTML/GSAP HyperFrames overlays (which are NOT AI video).
 * - Never invents a provider or pretends an API is connected.
 * - Default rendering pipeline (FFmpeg Ken Burns + HyperFrames overlays) stays intact.
 */
export interface I2vProviderConfig {
  enabled: boolean;
  provider: string;
  apiUrl: string;
  hasApiKey: boolean;
  maxScenesPerEpisode: number;
  targetRoles: string[];
}

export interface I2vProviderStatus {
  enabled: boolean;
  configured: boolean;
  provider: string;
  mode: 'disabled' | 'unconfigured' | 'configured_external';
  maxScenesPerEpisode: number;
  targetRoles: string[];
  note: string;
}

export interface I2vHeroSceneCandidate {
  sceneIndex: number;
  role: string;
  priorityScore: number;
  reason: string;
  suggestedDurationSec: number;
}

export interface I2vGenerationRequest {
  imagePath: string;
  motionPrompt: string;
  durationSec: number;
  aspectRatio: '16:9' | '9:16';
  outputPath: string;
}

export class I2vNotConfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'I2vNotConfiguredError';
  }
}

export function resolveI2vProviderConfig(): I2vProviderConfig {
  const enabled = process.env.I2V_ENABLED === '1';
  const provider = String(process.env.I2V_PROVIDER || 'none').trim() || 'none';
  const apiUrl = String(process.env.I2V_API_URL || '').trim();
  const hasApiKey = Boolean(String(process.env.I2V_API_KEY || '').trim());
  const rawMax = Number(process.env.I2V_MAX_SCENES_PER_EPISODE);
  const maxScenesPerEpisode =
    Number.isFinite(rawMax) && rawMax >= 1 && rawMax <= 10 ? Math.round(rawMax) : 3;
  const rawRoles = String(process.env.I2V_TARGET_ROLES || 'hook,climax')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  return {
    enabled,
    provider,
    apiUrl,
    hasApiKey,
    maxScenesPerEpisode,
    targetRoles: rawRoles.length > 0 ? rawRoles : ['hook', 'climax'],
  };
}

export function getI2vProviderStatus(): I2vProviderStatus {
  const cfg = resolveI2vProviderConfig();
  if (!cfg.enabled) {
    return {
      enabled: false,
      configured: false,
      provider: cfg.provider,
      mode: 'disabled',
      maxScenesPerEpisode: cfg.maxScenesPerEpisode,
      targetRoles: cfg.targetRoles,
      note: 'Optional AI image-to-video is disabled. Rendering uses FFmpeg Ken Burns base motion plus HTML/GSAP HyperFrames overlays (not AI video).',
    };
  }
  const configured =
    cfg.provider !== 'none' &&
    /^https?:\/\//i.test(cfg.apiUrl) &&
    cfg.hasApiKey;
  if (!configured) {
    return {
      enabled: true,
      configured: false,
      provider: cfg.provider,
      mode: 'unconfigured',
      maxScenesPerEpisode: cfg.maxScenesPerEpisode,
      targetRoles: cfg.targetRoles,
      note: 'I2V_ENABLED=1 is set, but no external provider URL/API key is configured (set I2V_PROVIDER, I2V_API_URL, and I2V_API_KEY). Falling back cleanly to FFmpeg Ken Burns.',
    };
  }
  return {
    enabled: true,
    configured: true,
    provider: cfg.provider,
    mode: 'configured_external',
    maxScenesPerEpisode: cfg.maxScenesPerEpisode,
    targetRoles: cfg.targetRoles,
    note: `External I2V provider "${cfg.provider}" configured for up to ${cfg.maxScenesPerEpisode} hero scene(s) per episode (${cfg.targetRoles.join(', ')}).`,
  };
}

/**
 * Selects hero scenes eligible for optional external I2V generation without touching the default pipeline.
 */
export function selectHeroScenesForI2v(
  blueprint: MBScriptBlueprint,
  creativeDirection?: StoryCreativeDirection | null,
  maxScenesOverride?: number
): I2vHeroSceneCandidate[] {
  const cfg = resolveI2vProviderConfig();
  const limit = Math.max(1, Math.min(10, maxScenesOverride ?? cfg.maxScenesPerEpisode));
  const roleSet = new Set(cfg.targetRoles);
  const scenes = blueprint.scenes || [];

  const candidates = scenes.map((sc, idx) => {
    const role = String(sc.role || (idx === 0 ? 'hook' : idx === scenes.length - 1 ? 'outro' : 'body')).toLowerCase();
    let score = 0;
    const reasons: string[] = [];

    if (idx === 0 || role === 'hook') {
      score += 50;
      reasons.push('Opening hook scene');
    }
    if (role === 'climax' || role === 'reveal' || role === 'twist') {
      score += 45;
      reasons.push(`Narrative peak beat (${role})`);
    }
    if (roleSet.has(role)) {
      score += 20;
      reasons.push(`Matches configured target role (${role})`);
    }
    if (creativeDirection?.sceneVisualPlans[idx]?.cameraDistance === 'wide' && idx === 0) {
      score += 10;
    }
    if (sc.imagePrompt && sc.imagePrompt.trim().length >= 30) {
      score += 5;
    }

    return {
      sceneIndex: idx + 1,
      role,
      priorityScore: score,
      reason: reasons.length > 0 ? reasons.join(' · ') : 'Supporting hero visual',
      suggestedDurationSec: Math.min(5, Math.max(3, Math.round(sc.durationSec || 4))),
    };
  });

  return candidates
    .filter((c) => c.priorityScore >= 25)
    .sort((a, b) => b.priorityScore - a.priorityScore || a.sceneIndex - b.sceneIndex)
    .slice(0, limit);
}

/**
 * Guarded entry point for external I2V generation.
 * Never fabricates clips or mocks an unconnected provider.
 */
export async function generateI2vSceneClip(_req: I2vGenerationRequest): Promise<never> {
  const status = getI2vProviderStatus();
  throw new I2vNotConfiguredError(
    status.mode === 'configured_external'
      ? `External I2V provider adapter for "${status.provider}" requires provider-specific payload integration before live execution.`
      : status.note
  );
}
