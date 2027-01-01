import type { MBHookMood, MBPillar, MBRenderMode, MBVideoAspectRatio } from './mbRahasyaTypes';

export type QualityContractId =
  | 'youtube_long_master'
  | 'youtube_shorts_master'
  | 'instagram_reels_master'
  | 'studio_preview_draft';

export type QualityTargetPlatform = 'youtube' | 'youtube_shorts' | 'instagram_reels' | 'preview';

export type NarrativeToneClass =
  | 'uplifting_growth'
  | 'investigative_scam'
  | 'historical_crisis'
  | 'policy_reform'
  | 'wealth_playbook';

export interface QualityContractProfile {
  id: QualityContractId;
  label: string;
  description: string;
  targetPlatform: QualityTargetPlatform;
  orientation: MBVideoAspectRatio;
  aspectRatio: MBVideoAspectRatio;
  renderModeRequired: MBRenderMode;
  isPreviewOnly: boolean;
  publishEligible: boolean;
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  targetFps: number;
  minFps: number;
  strictFpsMatch: boolean;
  maxFreezeSecBlocker: number;
  maxFreezeSec: number;
  maxFreezeSecWarning: number;
  maxStaticHoldSecBlocker: number;
  maxStaticHoldSecWarning: number;
  maxDuplicateFramePctBlocker: number;
  maxHyperframesFallbackPct: number;
  allowFallbackThumbnailCover: boolean;
  requireCertifiedTemplate: boolean;
  requireCertifiedTemplates: boolean;
  targetLufs: number;
  lufsTolerance: number;
  truePeakMaxDbtp: number;
  maxAvSyncDriftSec: number;
  maxAudioSilenceSec: number;
  minBodyFontPx1080: number;
  minFooterFontPx1080: number;
  minWcagContrastRatio: number;
  captionSafeTopRatioLandscape: number;
  captionSafeTopRatioPortrait: number;
  maxVisionAutoRejectConfidence: number;
  minVisionHumanReviewConfidence: number;
  visionConfidenceAutoReject: number;
  visionConfidenceHumanReview: number;
  maxAutoRepairAttempts: number;
  maxOverlayCollisions: number;
}

export const QUALITY_CONTRACT_PROFILES: Record<QualityContractId, QualityContractProfile> = {
  youtube_long_master: {
    id: 'youtube_long_master',
    label: 'YouTube Master (1080p 16:9)',
    description: 'Strict 1920x1080 30fps CFR production master with zero frozen outro holds and strict QA/thumbnail gates.',
    targetPlatform: 'youtube',
    orientation: '16:9',
    aspectRatio: '16:9',
    renderModeRequired: 'cinema',
    isPreviewOnly: false,
    publishEligible: true,
    width: 1920,
    height: 1080,
    minWidth: 1920,
    minHeight: 1080,
    targetFps: 30,
    minFps: 30,
    strictFpsMatch: true,
    maxFreezeSecBlocker: 2.0,
    maxFreezeSec: 2.0,
    maxFreezeSecWarning: 1.2,
    maxStaticHoldSecBlocker: 7.5,
    maxStaticHoldSecWarning: 5.5,
    maxDuplicateFramePctBlocker: 35,
    maxHyperframesFallbackPct: 25,
    allowFallbackThumbnailCover: false,
    requireCertifiedTemplate: true,
    requireCertifiedTemplates: true,
    targetLufs: -14,
    lufsTolerance: 1.5,
    truePeakMaxDbtp: -1.0,
    maxAvSyncDriftSec: 0.12,
    maxAudioSilenceSec: 1.5,
    minBodyFontPx1080: 24,
    minFooterFontPx1080: 18,
    minWcagContrastRatio: 4.5,
    captionSafeTopRatioLandscape: 0.74,
    captionSafeTopRatioPortrait: 0.66,
    maxVisionAutoRejectConfidence: 0.85,
    minVisionHumanReviewConfidence: 0.50,
    visionConfidenceAutoReject: 0.85,
    visionConfidenceHumanReview: 0.50,
    maxAutoRepairAttempts: 2,
    maxOverlayCollisions: 0,
  },
  youtube_shorts_master: {
    id: 'youtube_shorts_master',
    label: 'YouTube Shorts Master (1080x1920)',
    description: 'Strict 1080x1920 vertical master respecting YouTube Shorts player chrome safe zones.',
    targetPlatform: 'youtube_shorts',
    orientation: '9:16',
    aspectRatio: '9:16',
    renderModeRequired: 'cinema',
    isPreviewOnly: false,
    publishEligible: true,
    width: 1080,
    height: 1920,
    minWidth: 1080,
    minHeight: 1920,
    targetFps: 30,
    minFps: 30,
    strictFpsMatch: true,
    maxFreezeSecBlocker: 1.8,
    maxFreezeSec: 1.8,
    maxFreezeSecWarning: 1.0,
    maxStaticHoldSecBlocker: 6.5,
    maxStaticHoldSecWarning: 4.5,
    maxDuplicateFramePctBlocker: 35,
    maxHyperframesFallbackPct: 25,
    allowFallbackThumbnailCover: false,
    requireCertifiedTemplate: true,
    requireCertifiedTemplates: true,
    targetLufs: -14,
    lufsTolerance: 1.5,
    truePeakMaxDbtp: -1.0,
    maxAvSyncDriftSec: 0.10,
    maxAudioSilenceSec: 1.2,
    minBodyFontPx1080: 26,
    minFooterFontPx1080: 19,
    minWcagContrastRatio: 4.5,
    captionSafeTopRatioLandscape: 0.74,
    captionSafeTopRatioPortrait: 0.64,
    maxVisionAutoRejectConfidence: 0.85,
    minVisionHumanReviewConfidence: 0.50,
    visionConfidenceAutoReject: 0.85,
    visionConfidenceHumanReview: 0.50,
    maxAutoRepairAttempts: 2,
    maxOverlayCollisions: 0,
  },
  instagram_reels_master: {
    id: 'instagram_reels_master',
    label: 'Instagram Reels Master (1080x1920)',
    description: 'Strict 1080x1920 vertical master honoring Instagram Reels bottom caption & right-rail safe margins.',
    targetPlatform: 'instagram_reels',
    orientation: '9:16',
    aspectRatio: '9:16',
    renderModeRequired: 'cinema',
    isPreviewOnly: false,
    publishEligible: true,
    width: 1080,
    height: 1920,
    minWidth: 1080,
    minHeight: 1920,
    targetFps: 30,
    minFps: 30,
    strictFpsMatch: true,
    maxFreezeSecBlocker: 1.8,
    maxFreezeSec: 1.8,
    maxFreezeSecWarning: 1.0,
    maxStaticHoldSecBlocker: 6.5,
    maxStaticHoldSecWarning: 4.5,
    maxDuplicateFramePctBlocker: 35,
    maxHyperframesFallbackPct: 25,
    allowFallbackThumbnailCover: false,
    requireCertifiedTemplate: true,
    requireCertifiedTemplates: true,
    targetLufs: -14,
    lufsTolerance: 1.5,
    truePeakMaxDbtp: -1.0,
    maxAvSyncDriftSec: 0.10,
    maxAudioSilenceSec: 1.2,
    minBodyFontPx1080: 26,
    minFooterFontPx1080: 19,
    minWcagContrastRatio: 4.5,
    captionSafeTopRatioLandscape: 0.74,
    captionSafeTopRatioPortrait: 0.60,
    maxVisionAutoRejectConfidence: 0.85,
    minVisionHumanReviewConfidence: 0.50,
    visionConfidenceAutoReject: 0.85,
    visionConfidenceHumanReview: 0.50,
    maxAutoRepairAttempts: 2,
    maxOverlayCollisions: 0,
  },
  studio_preview_draft: {
    id: 'studio_preview_draft',
    label: 'Studio Preview Draft (720p — Not Publishable)',
    description: 'Fast 720p preview contract for timing/layout spot checks; hard-locked against production publishing.',
    targetPlatform: 'preview',
    orientation: '16:9',
    aspectRatio: '16:9',
    renderModeRequired: 'fast',
    isPreviewOnly: true,
    publishEligible: false,
    width: 1280,
    height: 720,
    minWidth: 1280,
    minHeight: 720,
    targetFps: 30,
    minFps: 30,
    strictFpsMatch: false,
    maxFreezeSecBlocker: 3.5,
    maxFreezeSec: 3.5,
    maxFreezeSecWarning: 2.0,
    maxStaticHoldSecBlocker: 10.0,
    maxStaticHoldSecWarning: 6.0,
    maxDuplicateFramePctBlocker: 55,
    maxHyperframesFallbackPct: 100,
    allowFallbackThumbnailCover: false,
    requireCertifiedTemplate: false,
    requireCertifiedTemplates: false,
    targetLufs: -14,
    lufsTolerance: 2.5,
    truePeakMaxDbtp: -0.5,
    maxAvSyncDriftSec: 0.25,
    maxAudioSilenceSec: 2.0,
    minBodyFontPx1080: 20,
    minFooterFontPx1080: 16,
    minWcagContrastRatio: 4.0,
    captionSafeTopRatioLandscape: 0.74,
    captionSafeTopRatioPortrait: 0.64,
    maxVisionAutoRejectConfidence: 0.90,
    minVisionHumanReviewConfidence: 0.55,
    visionConfidenceAutoReject: 0.90,
    visionConfidenceHumanReview: 0.55,
    maxAutoRepairAttempts: 1,
    maxOverlayCollisions: 2,
  },
};

export function listQualityContractProfiles(): QualityContractProfile[] {
  return Object.values(QUALITY_CONTRACT_PROFILES);
}

export function resolveQualityContractProfile(
  input?:
    | string
    | null
    | {
        qualityContractId?: string | null;
        renderMode?: MBRenderMode | null;
        aspectRatio?: MBVideoAspectRatio | null;
        targetPlatform?: QualityTargetPlatform | null;
      }
): QualityContractProfile {
  const params =
    typeof input === 'string'
      ? { qualityContractId: input }
      : input || {};
  const reqId = (params.qualityContractId || '').trim() as QualityContractId;
  if (reqId && reqId in QUALITY_CONTRACT_PROFILES) {
    const base = QUALITY_CONTRACT_PROFILES[reqId];
    if (base.id === 'studio_preview_draft' && params.aspectRatio === '9:16') {
      return {
        ...base,
        orientation: '9:16',
        aspectRatio: '9:16',
        width: 720,
        height: 1280,
        minWidth: 720,
        minHeight: 1280,
      };
    }
    return base;
  }
  if (params.renderMode === 'fast') {
    const base = QUALITY_CONTRACT_PROFILES.studio_preview_draft;
    return params.aspectRatio === '9:16'
      ? {
          ...base,
          orientation: '9:16',
          aspectRatio: '9:16',
          width: 720,
          height: 1280,
          minWidth: 720,
          minHeight: 1280,
        }
      : base;
  }
  if (params.aspectRatio === '9:16') {
    return params.targetPlatform === 'instagram_reels'
      ? QUALITY_CONTRACT_PROFILES.instagram_reels_master
      : QUALITY_CONTRACT_PROFILES.youtube_shorts_master;
  }
  return QUALITY_CONTRACT_PROFILES.youtube_long_master;
}

const UPLIFTING_GROWTH_RE =
  /(?:\bupi\b|\bnpci\b|digital\s+india|fintech|inclusion|unicorn|innovation|startup|growth|success|revolution|empower|jam\s+trinity|aadhaar|rupay|भरोसा|क्रांति|सफलता|गर्व|उड़ान|डिजिटल\s+इंडिया|यूपीआई|उपलब्धि)/i;
const SCAM_CRISIS_RE =
  /(?:scam|fraud|ponzi|collapse|crash|default|bankrupt|bubble|bribe|launder|arrest|prison|sebi\s+order|lehman|harshad|2008|1992|घोटाला|धोखा|फ़र्ज़ी|पतन|क्रैश|बर्बाद|दिवालिया|संकट)/i;
const POLICY_REFORM_RE =
  /(?:rbi|sebi|budget|tax|gst|policy|act|tariff|regulation|reform|reserve\s+bank|parliament|संविधान|कानून|बजट|नीति|रिज़र्व\s+बैंक|कर)/i;

export function classifyNarrativeTone(params: {
  title?: string;
  summary?: string;
  pillar?: MBPillar | string;
  hookMood?: MBHookMood | string;
  narrationSample?: string;
}): NarrativeToneClass {
  const hay = `${params.title || ''} ${params.summary || ''} ${params.narrationSample || ''}`;
  if (SCAM_CRISIS_RE.test(hay) || params.pillar === 'scams_and_frauds' || params.pillar === 'market_crashes') {
    if (UPLIFTING_GROWTH_RE.test(hay) && !/(?:scam|fraud|crash|collapse|घोटाला|बर्बाद)/i.test(hay)) {
      return 'uplifting_growth';
    }
    return params.pillar === 'scams_and_frauds' ? 'investigative_scam' : 'historical_crisis';
  }
  if (UPLIFTING_GROWTH_RE.test(hay)) {
    return 'uplifting_growth';
  }
  if (POLICY_REFORM_RE.test(hay) || params.pillar === 'banking_and_currency') {
    return 'policy_reform';
  }
  if (params.pillar === 'money_psychology' || params.pillar === 'middle_class_money' || params.pillar === 'rags_to_riches') {
    return 'wealth_playbook';
  }
  if (params.hookMood === 'shock' || params.hookMood === 'urgent') {
    return 'historical_crisis';
  }
  return 'wealth_playbook';
}

export function deterministicStringHash(input: string): string {
  // Pure FNV-1a + Murmur-style 64-bit hex digest so shared client/server TS modules stay isomorphic without node:crypto.
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619) >>> 0;
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 2246822519) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}
