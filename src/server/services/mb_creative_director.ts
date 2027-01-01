import type {
  MBCameraMotion,
  MBScriptBlueprint,
  MBTransition,
} from '../../shared/mbRahasyaTypes';
import {
  detectHistoricalPeriodBand,
  extractGroundedLocations,
  extractStructuredCharacterProfiles,
  runContinuityAudit,
  type ContinuityAuditReport,
  type StructuredCharacterProfile,
} from '../../shared/characterProfiles';
import {
  DOC_RENDER_TEMPLATES,
  hashEpisodeSeedString,
  resolveDocRenderTemplate,
  selectBrandThemeVariantId,
  selectNextOpeningType,
  type DocOpeningTypeId,
  type DocRenderTemplate,
} from '../../shared/docRenderTemplates';
import {
  MOTION_PROFILES,
  selectNextMotionProfile,
  type MotionProfileSpec,
} from '../../shared/motionProfiles';
import {
  THUMBNAIL_STYLES_52,
  inferThumbnailTopicTone,
  isThumbnailStyleCompatibleWithStory,
  type ThumbnailStyleSpec,
} from '../../shared/thumbnailStyles52';
import { classifyNarrativeTone } from '../../shared/qualityContracts';
import { OUTRO_VARIANT_IDS } from '../engines/render_cooldown_scheduler';

export type StoryGenre =
  | 'financial_thriller'
  | 'corporate_rise_fall'
  | 'historical_investigation'
  | 'economic_explainer'
  | 'human_psychology_essay'
  | 'startup_duel'
  | 'banking_crisis';

export type NarrativeStructure =
  | 'cold_open_mystery'
  | 'rise_and_fall_arc'
  | 'countdown_crisis'
  | 'side_by_side_duel'
  | 'three_act_investigation'
  | 'layered_explainer';

export type CameraAngle =
  | 'eye_level'
  | 'low_angle_power'
  | 'high_angle_scale'
  | 'over_shoulder'
  | 'dutch_tension'
  | 'overhead_flatlay'
  | 'macro_detail';

export type CameraDistance =
  | 'extreme_wide'
  | 'wide'
  | 'medium'
  | 'medium_closeup'
  | 'closeup'
  | 'macro';

export type ShotComposition =
  | 'rule_of_thirds_left'
  | 'rule_of_thirds_right'
  | 'centered_symmetry'
  | 'leading_lines'
  | 'split_frame'
  | 'foreground_frame';

export type LightingPreset =
  | 'chiaroscuro_amber'
  | 'cold_fluorescent_noir'
  | 'golden_hour_warm'
  | 'monsoon_sodium'
  | 'overhead_dossier'
  | 'rim_lit_silhouette'
  | 'high_key_editorial';

export type AtmospherePreset =
  | 'clean_crisp'
  | 'light_rain_mist'
  | 'archival_dust'
  | 'soft_smoke_beams'
  | 'neon_bokeh'
  | 'paper_grain';

export interface SceneVisualPlan {
  sceneIndex: number;
  role: string;
  storytellingOpportunity: string;
  cameraAngle: CameraAngle;
  cameraDistance: CameraDistance;
  composition: ShotComposition;
  cameraMovement: MBCameraMotion;
  lighting: LightingPreset;
  atmosphere: AtmospherePreset;
  transitionOut: MBTransition;
}

export interface StoryCreativeDirection {
  episodeKey: string;
  genre: StoryGenre;
  narrativeStructure: NarrativeStructure;
  emotionalDirection: {
    openingTone: string;
    midEscalation: string;
    climaxTone: string;
    resolutionTone: string;
    pacingTarget: 'measured' | 'balanced' | 'urgent';
  };
  historicalPeriod: string;
  locations: string[];
  lightingStrategy: string;
  colorGradingStrategy: string;
  typographyVoice: string;
  editingRhythm: {
    avgShotTargetSec: number;
    transitionStyle: string;
    visualVarietyScore: number;
  };
  selectedTemplate: {
    id: string;
    name: string;
    family: string;
    matchScore: number;
    matchReason: string;
  };
  selectedMotionProfile: {
    id: string;
    label: string;
    reason: string;
  };
  selectedOpeningType: DocOpeningTypeId;
  selectedOutroVariant: string;
  selectedBrandThemeId: string;
  recommendedBgmTrack: string;
  recommendedThumbnailStyle: {
    id: string;
    name: string;
    layoutFamily: string;
    topicTone: string;
    reason: string;
  };
  sceneVisualPlans: SceneVisualPlan[];
  characterProfiles: StructuredCharacterProfile[];
  continuity: ContinuityAuditReport;
  rationale: string[];
}

const BGM_BY_GENRE: Record<StoryGenre, string[]> = {
  financial_thriller: [
    'bgm_02_investigation_fraud_dossier.mp3',
    'bgm_01_crisis_crash_tension.mp3',
    'bgm_15_regulator_courtroom_verdict.mp3',
    'bgm_14_wallstreet_afterhours.mp3',
    'bgm_09_banking_vault_sub.mp3',
    'bgm_17_credit_cycle_strings.mp3',
  ],
  banking_crisis: [
    'bgm_01_crisis_crash_tension.mp3',
    'bgm_09_banking_vault_sub.mp3',
    'bgm_17_credit_cycle_strings.mp3',
    'bgm_13_sovereign_debt_clock.mp3',
    'bgm_15_regulator_courtroom_verdict.mp3',
    'bgm_12_commodity_bullion_drift.mp3',
  ],
  corporate_rise_fall: [
    'bgm_03_empires_corporate_boardroom.mp3',
    'bgm_16_tech_disruption_pulse.mp3',
    'bgm_20_longform_epilogue_cello.mp3',
    'bgm_11_tech_equity_pulse.mp3',
    'bgm_14_wallstreet_afterhours.mp3',
    'bgm_04_india_dalal_mumbai_twilight.mp3',
  ],
  historical_investigation: [
    'bgm_05_archive_heritage_piano.mp3',
    'bgm_04_india_dalal_mumbai_twilight.mp3',
    'bgm_12_commodity_bullion_drift.mp3',
    'bgm_13_sovereign_debt_clock.mp3',
    'bgm_07_macro_policy_briefing.mp3',
    'bgm_18_bazaar_acoustic_drone.mp3',
  ],
  economic_explainer: [
    'bgm_07_macro_policy_briefing.mp3',
    'bgm_19_tax_ledger_minimal.mp3',
    'bgm_18_bazaar_acoustic_drone.mp3',
    'bgm_13_sovereign_debt_clock.mp3',
    'bgm_08_retail_margin_pulse.mp3',
    'bgm_06_outro_cta_resolution.mp3',
  ],
  human_psychology_essay: [
    'bgm_05_archive_heritage_piano.mp3',
    'bgm_20_longform_epilogue_cello.mp3',
    'bgm_06_outro_cta_resolution.mp3',
    'bgm_19_tax_ledger_minimal.mp3',
    'bgm_18_bazaar_acoustic_drone.mp3',
    'bgm_08_retail_margin_pulse.mp3',
  ],
  startup_duel: [
    'bgm_10_startup_growth_horizon.mp3',
    'bgm_16_tech_disruption_pulse.mp3',
    'bgm_08_retail_margin_pulse.mp3',
    'bgm_11_tech_equity_pulse.mp3',
    'bgm_14_wallstreet_afterhours.mp3',
    'bgm_03_empires_corporate_boardroom.mp3',
  ],
};

export const ALL_CANONICAL_BGM_TRACKS: readonly string[] = [
  'bgm_01_crisis_crash_tension.mp3',
  'bgm_02_investigation_fraud_dossier.mp3',
  'bgm_03_empires_corporate_boardroom.mp3',
  'bgm_04_india_dalal_mumbai_twilight.mp3',
  'bgm_05_archive_heritage_piano.mp3',
  'bgm_06_outro_cta_resolution.mp3',
  'bgm_07_macro_policy_briefing.mp3',
  'bgm_08_retail_margin_pulse.mp3',
  'bgm_09_banking_vault_sub.mp3',
  'bgm_10_startup_growth_horizon.mp3',
  'bgm_11_tech_equity_pulse.mp3',
  'bgm_12_commodity_bullion_drift.mp3',
  'bgm_13_sovereign_debt_clock.mp3',
  'bgm_14_wallstreet_afterhours.mp3',
  'bgm_15_regulator_courtroom_verdict.mp3',
  'bgm_16_tech_disruption_pulse.mp3',
  'bgm_17_credit_cycle_strings.mp3',
  'bgm_18_bazaar_acoustic_drone.mp3',
  'bgm_19_tax_ledger_minimal.mp3',
  'bgm_20_longform_epilogue_cello.mp3',
];

function inferStoryGenre(blueprint: MBScriptBlueprint): StoryGenre {
  // Prioritize explicit pillar metadata before loose keyword fallbacks
  const text = `${blueprint.epic || ''} ${blueprint.title || ''} ${blueprint.titleHinglish || ''} ${blueprint.summary || ''}`.toLowerCase();
  switch (blueprint.pillar) {
    case 'scams_and_frauds':
      return 'financial_thriller';
    case 'market_crashes':
      return 'banking_crisis';
    case 'banking_and_currency':
      // Route explanatory monetary/tax/policy/UPI pieces to economic_explainer instead of forcing banking_crisis
      if (/(tax|gst|policy|inflation|upi|npci|interest rate|repo|bond|deficit|subsidy|gdp|budget|महंगाई|नीति|कर|टैक्स|ब्याज|बजट)/i.test(text) && !/(crash|collapse|bankrupt|default|run on|संकट|दिवालिया|डुबो|गिरवी)/i.test(text)) {
        return 'economic_explainer';
      }
      return 'banking_crisis';
    case 'money_psychology':
    case 'middle_class_money':
      if (/(tax|gst|emi|bnpl|fd|sip|ppf|inflation|interest|compounding|credit card|कर|ब्याज|महंगाई|निवेश|मुद्रास्फीति)/i.test(text)) {
        return 'economic_explainer';
      }
      return 'human_psychology_essay';
    case 'corporate_wars':
    case 'startups_entrepreneurs':
      return 'startup_duel';
    case 'corporate_empires':
    case 'billionaire_stories':
    case 'rags_to_riches':
      return 'corporate_rise_fall';
    case 'financial_history':
      return 'historical_investigation';
    default:
      break;
  }
  if (/scam|fraud|घोटाला|कांड|ponzi|receipt|fake/.test(text)) return 'financial_thriller';
  if (/crash|collapse|bankrupt|default|pledge|gold|47 tonne|crisis|मंदी|दिवालिया/.test(text)) return 'banking_crisis';
  if (/psychology|bias|fear|डर|loss aversion|salary|middle class/.test(text)) return 'human_psychology_essay';
  if (/vs|versus|war|startup|rival|iphone|duel|जंग/.test(text)) return 'startup_duel';
  if (/empire|ceo|founder|rise|fall|nokia|rockefeller/.test(text)) return 'corporate_rise_fall';
  if (blueprint.epic === 'india' || /\b18\d{2}\b|\b19\d{2}\b/.test(text)) return 'historical_investigation';
  return 'economic_explainer';
}

function inferNarrativeStructure(genre: StoryGenre, blueprint: MBScriptBlueprint): NarrativeStructure {
  const sceneCount = blueprint.scenes?.length || 0;
  if (genre === 'financial_thriller') return 'cold_open_mystery';
  if (genre === 'banking_crisis') return 'countdown_crisis';
  if (genre === 'startup_duel') return 'side_by_side_duel';
  if (genre === 'corporate_rise_fall') return 'rise_and_fall_arc';
  if (sceneCount >= 8) return 'three_act_investigation';
  return 'layered_explainer';
}

function inferEmotionalDirection(genre: StoryGenre): StoryCreativeDirection['emotionalDirection'] {
  switch (genre) {
    case 'financial_thriller':
      return {
        openingTone: 'Suspenseful intrigue & unanswered contradiction',
        midEscalation: 'Tightening evidentiary tension',
        climaxTone: 'Sharp exposure & systemic fallout',
        resolutionTone: 'Sobering institutional lesson',
        pacingTarget: 'urgent',
      };
    case 'banking_crisis':
      return {
        openingTone: 'High-stakes countdown gravity',
        midEscalation: 'Compounding systemic pressure',
        climaxTone: 'Breaking point / emergency intervention',
        resolutionTone: 'Aftermath & structural warning',
        pacingTarget: 'urgent',
      };
    case 'human_psychology_essay':
      return {
        openingTone: 'Relatable personal recognition',
        midEscalation: 'Quiet cognitive dissonance',
        climaxTone: 'Aha-moment reveal of hidden bias',
        resolutionTone: 'Warm grounded clarity',
        pacingTarget: 'measured',
      };
    case 'startup_duel':
      return {
        openingTone: 'High-energy contrast of two giants',
        midEscalation: 'Strategic missteps & counter-moves',
        climaxTone: 'Decisive market pivot',
        resolutionTone: 'Strategic takeaway',
        pacingTarget: 'balanced',
      };
    case 'corporate_rise_fall':
      return {
        openingTone: 'Scale & ambition',
        midEscalation: 'Hubris vs market reality',
        climaxTone: 'Sudden reversal of fortune',
        resolutionTone: 'Reflective legacy epitaph',
        pacingTarget: 'balanced',
      };
    case 'historical_investigation':
      return {
        openingTone: 'Atmospheric time-capsule immersion',
        midEscalation: 'Archival trail building',
        climaxTone: 'Decisive historical turning point',
        resolutionTone: 'Echo in today’s economy',
        pacingTarget: 'measured',
      };
    default:
      return {
        openingTone: 'Curious question with crisp stakes',
        midEscalation: 'Layered data reveals',
        climaxTone: 'Counter-intuitive insight',
        resolutionTone: 'Actionable mental model',
        pacingTarget: 'balanced',
      };
  }
}

const ANGLE_CYCLE: CameraAngle[] = [
  'low_angle_power',
  'eye_level',
  'over_shoulder',
  'high_angle_scale',
  'macro_detail',
  'dutch_tension',
  'overhead_flatlay',
];

const DISTANCE_CYCLE: CameraDistance[] = [
  'wide',
  'medium',
  'closeup',
  'extreme_wide',
  'medium_closeup',
  'macro',
];

const COMPOSITION_CYCLE: ShotComposition[] = [
  'rule_of_thirds_left',
  'leading_lines',
  'rule_of_thirds_right',
  'centered_symmetry',
  'foreground_frame',
  'split_frame',
];

const MOTION_CYCLE: MBCameraMotion[] = [
  'slow_push',
  'pan_right',
  'zoom_in_punch',
  'pull_out_reveal',
  'pan_left',
  'drift_up',
];

const TRANSITION_POOL: Record<StoryGenre, MBTransition[]> = {
  financial_thriller: ['fadeblack', 'wipeleft', 'dissolve', 'smoothleft'],
  banking_crisis: ['fadeblack', 'smoothleft', 'wipeleft', 'fade'],
  corporate_rise_fall: ['dissolve', 'fade', 'smoothleft', 'fadeblack'],
  historical_investigation: ['fade', 'dissolve', 'fadeblack'],
  economic_explainer: ['smoothleft', 'dissolve', 'wipeleft', 'fade'],
  human_psychology_essay: ['dissolve', 'fade'],
  startup_duel: ['wipeleft', 'smoothleft', 'fadeblack', 'dissolve'],
};

const LIGHTING_BY_GENRE: Record<StoryGenre, LightingPreset[]> = {
  financial_thriller: ['cold_fluorescent_noir', 'chiaroscuro_amber', 'rim_lit_silhouette'],
  banking_crisis: ['chiaroscuro_amber', 'monsoon_sodium', 'cold_fluorescent_noir'],
  corporate_rise_fall: ['rim_lit_silhouette', 'high_key_editorial', 'golden_hour_warm'],
  historical_investigation: ['monsoon_sodium', 'overhead_dossier', 'golden_hour_warm'],
  economic_explainer: ['high_key_editorial', 'overhead_dossier', 'golden_hour_warm'],
  human_psychology_essay: ['golden_hour_warm', 'chiaroscuro_amber', 'high_key_editorial'],
  startup_duel: ['cold_fluorescent_noir', 'rim_lit_silhouette', 'high_key_editorial'],
};

const ATMOSPHERE_BY_PERIOD: Record<string, AtmospherePreset[]> = {
  pre_1990_archival: ['archival_dust', 'paper_grain', 'soft_smoke_beams'],
  '1990s_liberalization': ['light_rain_mist', 'archival_dust', 'soft_smoke_beams'],
  '2000s_dotcom_gfc': ['cold_fluorescent_noir' as unknown as AtmospherePreset, 'clean_crisp', 'neon_bokeh'].filter(
    (x): x is AtmospherePreset => x === 'clean_crisp' || x === 'neon_bokeh'
  ),
  '2010s_mobile_fintech': ['clean_crisp', 'neon_bokeh'],
  modern_2020s: ['clean_crisp', 'neon_bokeh', 'soft_smoke_beams'],
};

function buildSceneVisualPlans(
  blueprint: MBScriptBlueprint,
  genre: StoryGenre,
  periodBand: string,
  episodeSeed: number
): SceneVisualPlan[] {
  const scenes = blueprint.scenes || [];
  const lightingPool = LIGHTING_BY_GENRE[genre];
  const transitionPool = TRANSITION_POOL[genre];
  const atmospherePool = ATMOSPHERE_BY_PERIOD[periodBand] || ['clean_crisp', 'soft_smoke_beams'];

  let prevMotion: MBCameraMotion | null = null;
  let prevAngle: CameraAngle | null = null;
  let prevComp: ShotComposition | null = null;
  let prevTrans: MBTransition | null = null;

  return scenes.map((sc, idx) => {
    const role = String(sc.role || (idx === 0 ? 'hook' : idx === scenes.length - 1 ? 'outro' : 'body'));
    const hasData = Boolean(sc.overlays?.dataGraphic || /\d+%|\bcrore\b|₹|\$/i.test(sc.narrationLine || ''));

    // Purposeful role-aware overrides with anti-repeat cycling
    let cameraAngle = ANGLE_CYCLE[(episodeSeed + idx * 3) % ANGLE_CYCLE.length];
    if (role === 'hook') cameraAngle = idx === 0 ? 'low_angle_power' : 'dutch_tension';
    else if (hasData) cameraAngle = idx % 2 === 0 ? 'overhead_flatlay' : 'eye_level';
    if (cameraAngle === prevAngle) {
      cameraAngle = ANGLE_CYCLE[(ANGLE_CYCLE.indexOf(cameraAngle) + 1) % ANGLE_CYCLE.length];
    }

    let cameraDistance = DISTANCE_CYCLE[(episodeSeed + idx * 2) % DISTANCE_CYCLE.length];
    if (idx === 0) cameraDistance = 'wide';
    else if (role === 'climax') cameraDistance = 'closeup';
    else if (hasData) cameraDistance = 'medium_closeup';

    let composition = COMPOSITION_CYCLE[(episodeSeed + idx * 5) % COMPOSITION_CYCLE.length];
    if (composition === prevComp) {
      composition = COMPOSITION_CYCLE[(COMPOSITION_CYCLE.indexOf(composition) + 1) % COMPOSITION_CYCLE.length];
    }

    let cameraMovement = sc.cameraMotion && sc.cameraMotion !== prevMotion
      ? sc.cameraMotion
      : MOTION_CYCLE[(episodeSeed + idx) % MOTION_CYCLE.length];
    if (cameraMovement === prevMotion) {
      cameraMovement = MOTION_CYCLE[(MOTION_CYCLE.indexOf(cameraMovement) + 1) % MOTION_CYCLE.length];
    }

    const lighting = lightingPool[(episodeSeed + idx) % lightingPool.length];
    const atmosphere = atmospherePool[(episodeSeed + idx) % atmospherePool.length];

    let transitionOut = transitionPool[(episodeSeed + idx) % transitionPool.length];
    if (transitionOut === prevTrans && transitionPool.length > 1) {
      transitionOut = transitionPool[(transitionPool.indexOf(transitionOut) + 1) % transitionPool.length];
    }

    prevAngle = cameraAngle;
    prevComp = composition;
    prevMotion = cameraMovement;
    prevTrans = transitionOut;

    const storytellingOpportunity =
      role === 'hook'
        ? 'High-contrast cold open hero beat — prime candidate for visual pattern interrupt or optional I2V motion'
        : role === 'climax'
          ? 'Emotional/factual peak — hold slightly longer on reveal before sharp cut'
          : hasData
            ? 'Quantitative proof beat — leave negative space for animated HyperFrames chart/number pop'
            : idx === scenes.length - 1
              ? 'Resolution / lingering takeaway — smooth pull-out into branded outro'
              : 'Narrative continuity bridge — advance location or subject framing';

    return {
      sceneIndex: idx + 1,
      role,
      storytellingOpportunity,
      cameraAngle,
      cameraDistance,
      composition,
      cameraMovement,
      lighting,
      atmosphere,
      transitionOut,
    };
  });
}

function selectRecommendedThumbnailStyle(params: {
  blueprint: MBScriptBlueprint;
  genre: StoryGenre;
  recentThumbnailStyleIds: string[];
  episodeKey: string;
}): { style: ThumbnailStyleSpec; topicTone: string; reason: string } {
  const { blueprint, genre, recentThumbnailStyleIds, episodeKey } = params;
  const topicTone = inferThumbnailTopicTone({
    epic: blueprint.epic,
    pillar: blueprint.pillar,
    title: blueprint.title,
    hookMood: blueprint.hookMood,
  });
  const storyText = `${blueprint.title || ''} ${blueprint.summary || ''} ${blueprint.pillar || ''}`;
  const toneClass = classifyNarrativeTone({
    title: blueprint.title,
    summary: blueprint.summary,
    pillar: blueprint.pillar,
    hookMood: blueprint.hookMood,
  });
  const recentSet = new Set(recentThumbnailStyleIds.slice(0, 12));
  const compatibleAll = THUMBNAIL_STYLES_52.filter(
    (s) => isThumbnailStyleCompatibleWithStory(s, { toneClass, storyText }).compatible
  );
  const effectiveBasePool = compatibleAll.length > 0 ? compatibleAll : THUMBNAIL_STYLES_52;
  const freshPool = effectiveBasePool.filter((s) => !recentSet.has(s.id));
  const pool = freshPool.length > 0 ? freshPool : effectiveBasePool;

  const preferredFamiliesByGenre: Record<StoryGenre, string[]> = {
    financial_thriller: ['editorial_print', 'cinematic_poster', 'evidence_board'],
    banking_crisis: ['dual_split', 'cinematic_poster', 'bold_stat'],
    corporate_rise_fall: ['dual_split', 'portrait_hero', 'cinematic_poster'],
    historical_investigation: ['editorial_print', 'evidence_board', 'archival_frame'],
    economic_explainer: ['bold_stat', 'editorial_print', 'clean_diagram'],
    human_psychology_essay: ['portrait_hero', 'minimal_thesis', 'editorial_print'],
    startup_duel: ['dual_split', 'versus_clash', 'bold_stat'],
  };
  const prefFamilies = preferredFamiliesByGenre[genre] || [];

  const scored = pool.map((style) => {
    let score = 0;
    const toneList = (style.bestTones || []) as string[];
    if (toneList.includes(topicTone)) score += 4;
    if (prefFamilies.includes(style.family)) score += 3;
    if (style.textZone && style.textZone !== 'center') score += 1;
    const tie = hashEpisodeSeedString(`thumb:${episodeKey}:${style.id}`);
    return { style, score, tie };
  });
  scored.sort((a, b) => b.score - a.score || a.tie - b.tie);
  const best = scored[0]?.style || effectiveBasePool[0] || THUMBNAIL_STYLES_52[0];
  return {
    style: best,
    topicTone,
    reason: `Matched ${genre.replace(/_/g, ' ')} tone (${topicTone}, class=${toneClass}) & layout family "${best.family}" while avoiding ${recentSet.size} recent thumbnail style(s).`,
  };
}

/**
 * Story-aware creative director built directly on top of the existing 30 templates,
 * 19 motion profiles, 52 thumbnail styles, 12 openings, 20 BGM tracks, and outro variants.
 */
export function buildStoryCreativeDirection(params: {
  blueprint: MBScriptBlueprint;
  episodeKey: string;
  recentTemplateIds?: string[];
  certifiedTemplateIds?: Set<string> | string[] | null;
  recentMotionProfiles?: string[];
  recentOpeningTypes?: string[];
  recentOutroVariants?: string[];
  recentBrandThemeIds?: string[];
  recentBgmTracks?: string[];
  recentThumbnailStyleIds?: string[];
  availableBgmTracks?: string[];
}): StoryCreativeDirection {
  const { blueprint, episodeKey } = params;
  const genre = inferStoryGenre(blueprint);
  const narrativeStructure = inferNarrativeStructure(genre, blueprint);
  const emotionalDirection = inferEmotionalDirection(genre);
  const period = detectHistoricalPeriodBand(blueprint);
  const locations = extractGroundedLocations(blueprint);
  const characterProfiles = extractStructuredCharacterProfiles(blueprint);
  const continuity = runContinuityAudit(blueprint, characterProfiles);
  const episodeSeed = hashEpisodeSeedString(`creative:${episodeKey}`);

  const sampleNarration = (blueprint.scenes || []).slice(0, 3).map((s) => s.narrationLine || '').join(' ');
  const storySummary = blueprint.conceptBreakdownHi || blueprint.summary || blueprint.seoDescription?.slice(0, 220);

  // 1) Reuse existing 30-template selector with tone compatibility & certification filtering
  const tplPick = resolveDocRenderTemplate({
    recentTemplateIds: params.recentTemplateIds || [],
    certifiedTemplateIds: params.certifiedTemplateIds ?? null,
    epic: blueprint.epic,
    pillar: blueprint.pillar,
    hookMood: blueprint.hookMood,
    yearTag: blueprint.yearTag,
    title: blueprint.title,
    summary: storySummary,
    sourceRef: blueprint.sourceRef,
    narrationSample: sampleNarration,
    episodeKey,
  });
  const selectedTemplateObj: DocRenderTemplate = tplPick.template || DOC_RENDER_TEMPLATES[0];

  // 2) Reuse existing 19-motion-profile selector
  const motionPick = selectNextMotionProfile({
    recentMotionProfiles: params.recentMotionProfiles || [],
    episodeKey,
    pillar: blueprint.pillar,
    hookMood: blueprint.hookMood,
    templateFamily: selectedTemplateObj.family,
  });
  const motionProfileObj: MotionProfileSpec = motionPick.profile || MOTION_PROFILES.documentary_drift;

  // 3) Reuse existing 12-opening-type selector
  const openingPick = selectNextOpeningType({
    recentOpeningTypes: params.recentOpeningTypes || [],
    episodeKey,
    epic: blueprint.epic,
    pillar: blueprint.pillar,
    hookMood: blueprint.hookMood,
    yearTag: blueprint.yearTag,
    title: blueprint.title,
    summary: storySummary,
  });

  // 4) Reuse existing brand theme rotator
  const selectedBrandThemeId = selectBrandThemeVariantId({
    recentBrandThemeIds: params.recentBrandThemeIds || [],
    episodeKey,
  });

  // 5) Reuse existing outro variants with anti-repeat (matches render_cooldown_scheduler cooldownWindow)
  const outroCooldownWindow = Math.max(1, OUTRO_VARIANT_IDS.length - 1);
  const recentOutros = new Set((params.recentOutroVariants || []).slice(0, outroCooldownWindow));
  const outroPool = OUTRO_VARIANT_IDS.filter((v) => !recentOutros.has(v));
  const chosenOutroPool = outroPool.length > 0 ? outroPool : [...OUTRO_VARIANT_IDS];
  const selectedOutroVariant = chosenOutroPool[episodeSeed % chosenOutroPool.length];

  // 6) Pick from all 20 BGM tracks matched to genre with fair LRU + cooldown-window anti-repeat (DEF-04)
  const preferredBgms = BGM_BY_GENRE[genre] || ['bgm_02_investigation_fraud_dossier.mp3'];
  const fullPool = params.availableBgmTracks?.length
    ? Array.from(new Set(params.availableBgmTracks.filter(Boolean)))
    : Array.from(ALL_CANONICAL_BGM_TRACKS);
  const availSet = new Set(fullPool);
  const recentList = (params.recentBgmTracks || []).filter(Boolean);
  const cooldownWindow = fullPool.length > 1 ? Math.min(5, fullPool.length - 1) : 0;
  const recentBgmSet = new Set(recentList.slice(0, cooldownWindow));

  // Helper: rank candidates by least-recently-used recency (never-used first, then oldest index, deterministic seed tie-break)
  const pickFairLru = (candidates: string[]): string => {
    const scored = candidates.map((track) => {
      const lastIdx = recentList.indexOf(track);
      const recencyScore = lastIdx === -1 ? Number.MAX_SAFE_INTEGER : lastIdx;
      const tie = hashEpisodeSeedString(`${episodeSeed}:bgm:${track}`);
      return { track, recencyScore, tie };
    });
    scored.sort((a, b) => b.recencyScore - a.recencyScore || a.tie - b.tie);
    // Pick from top least-recently-used tier (all never-used share MAX_SAFE_INTEGER -> deterministic uniform spread)
    return scored[0].track;
  };

  const genreAvailable = preferredBgms.filter((t) => availSet.has(t));
  const genreFresh = genreAvailable.filter((t) => !recentBgmSet.has(t));
  const anyFresh = fullPool.filter((t) => !recentBgmSet.has(t));
  const notImmediate = fullPool.filter((t) => t !== recentList[0]);

  const recommendedBgmTrack =
    genreFresh.length > 0
      ? pickFairLru(genreFresh)
      : anyFresh.length > 0
        ? pickFairLru(anyFresh)
        : notImmediate.length > 0
          ? pickFairLru(notImmediate)
          : fullPool[0] || preferredBgms[0];

  // 7) Pick from existing 52 thumbnail styles
  const thumbPick = selectRecommendedThumbnailStyle({
    blueprint,
    genre,
    recentThumbnailStyleIds: params.recentThumbnailStyleIds || [],
    episodeKey,
  });

  // 8) Scene-by-scene visual uniqueness plan
  const sceneVisualPlans = buildSceneVisualPlans(blueprint, genre, period.band, episodeSeed);

  // Measure real visual diversity across adjacent scenes
  let uniqueAdjacentPairs = 0;
  for (let i = 1; i < sceneVisualPlans.length; i++) {
    const prev = sceneVisualPlans[i - 1];
    const curr = sceneVisualPlans[i];
    if (
      prev.cameraAngle !== curr.cameraAngle &&
      prev.cameraMovement !== curr.cameraMovement &&
      prev.composition !== curr.composition
    ) {
      uniqueAdjacentPairs++;
    }
  }
  const visualVarietyScore =
    sceneVisualPlans.length <= 1
      ? 100
      : Math.round((uniqueAdjacentPairs / (sceneVisualPlans.length - 1)) * 100);

  const avgShotTargetSec =
    emotionalDirection.pacingTarget === 'urgent' ? 4.2 : emotionalDirection.pacingTarget === 'measured' ? 6.5 : 5.2;

  const lightingStrategy = LIGHTING_BY_GENRE[genre][0].replace(/_/g, ' ');
  const colorGradingStrategy = `${selectedTemplateObj.name} grade (${selectedTemplateObj.colorGrade.grayscale ? 'archival monochrome' : 'color documentary'}) with ${selectedBrandThemeId.replace(/_/g, ' ')} accents`;
  const typographyVoice = selectedTemplateObj.captionStyle === 'archival_strip' || selectedTemplateObj.colorGrade.grayscale
    ? 'Noto Serif Devanagari editorial headlines + crisp tabular sans numerals'
    : 'Noto Sans Devanagari high-contrast documentary headlines + tabular numerals';

  const rationale: string[] = [
    `Detected genre "${genre.replace(/_/g, ' ')}" with "${narrativeStructure.replace(/_/g, ' ')}" narrative structure for ${period.label}.`,
    `Selected template "${selectedTemplateObj.name}" (${tplPick.matchScore}/99 fit — ${tplPick.matchReason}).`,
    `Paired motion profile "${motionProfileObj.name}" and opening "${openingPick.openingType}" to avoid recent repeat patterns.`,
    `Matched BGM "${recommendedBgmTrack}" to ${emotionalDirection.pacingTarget} emotional pacing.`,
    thumbPick.reason,
  ];

  return {
    episodeKey,
    genre,
    narrativeStructure,
    emotionalDirection,
    historicalPeriod: period.label,
    locations,
    lightingStrategy,
    colorGradingStrategy,
    typographyVoice,
    editingRhythm: {
      avgShotTargetSec,
      transitionStyle: TRANSITION_POOL[genre].join(', '),
      visualVarietyScore,
    },
    selectedTemplate: {
      id: selectedTemplateObj.id,
      name: selectedTemplateObj.name,
      family: selectedTemplateObj.family,
      matchScore: tplPick.matchScore,
      matchReason: tplPick.matchReason,
    },
    selectedMotionProfile: {
      id: motionProfileObj.id,
      label: motionProfileObj.name,
      reason: `Tone-matched to ${genre.replace(/_/g, ' ')} & ${selectedTemplateObj.family} template family`,
    },
    selectedOpeningType: openingPick.openingType,
    selectedOutroVariant,
    selectedBrandThemeId,
    recommendedBgmTrack,
    recommendedThumbnailStyle: {
      id: thumbPick.style.id,
      name: thumbPick.style.name,
      layoutFamily: thumbPick.style.family,
      topicTone: thumbPick.topicTone,
      reason: thumbPick.reason,
    },
    sceneVisualPlans,
    characterProfiles,
    continuity,
    rationale,
  };
}
