import { MB_EXTRA_CHARACTERS } from './mbExtraCharacters';
import type { MBScriptBlueprint } from './mbRahasyaTypes';

export interface StructuredCharacterProfile {
  id: string;
  name: string;
  identity: string;
  role: string;
  appearance: string;
  clothing: string;
  ageDescription: string;
  physicalAttributes: string;
  referenceImagePath?: string | null;
  characterSeed?: number | null;
  sceneSpecificInstructions: Array<{ sceneIndex: number; note: string }>;
  source: 'json_explicit' | 'catalog_matched' | 'scene_inferred';
}

export interface ContinuityIssue {
  severity: 'info' | 'warning' | 'blocker';
  category: 'wardrobe' | 'historical_period' | 'location' | 'lighting' | 'character_identity';
  sceneIndices: number[];
  message: string;
  recommendation: string;
}

export interface ContinuityAuditReport {
  score: number; // 0..100
  periodLabel: string;
  detectedLocations: string[];
  characterCount: number;
  issues: ContinuityIssue[];
  summary: string;
}

type HistoricalEraBand =
  | 'pre_1990_archival'
  | '1990s_liberalization'
  | '2000s_dotcom_gfc'
  | '2010s_mobile_fintech'
  | 'modern_2020s';

export function detectHistoricalPeriodBand(blueprint: Pick<MBScriptBlueprint, 'yearTag' | 'title' | 'titleHinglish' | 'summary' | 'seoDescription'>): {
  band: HistoricalEraBand;
  label: string;
  maxYear: number | null;
} {
  const combined = `${blueprint.yearTag || ''} ${blueprint.title || ''} ${blueprint.titleHinglish || ''} ${blueprint.summary || ''} ${blueprint.seoDescription || ''}`;
  const years = (combined.match(/\b(18\d{2}|19\d{2}|20[0-2]\d)\b/g) || []).map(Number);
  const maxYear = years.length > 0 ? Math.max(...years) : null;
  const minYear = years.length > 0 ? Math.min(...years) : null;

  if (maxYear !== null && maxYear < 1990) {
    return { band: 'pre_1990_archival', label: `Pre-1990 Archival (${minYear === maxYear ? maxYear : `${minYear}–${maxYear}`})`, maxYear };
  }
  if (maxYear !== null && maxYear <= 1999) {
    return { band: '1990s_liberalization', label: `1990s Era (${minYear === maxYear ? maxYear : `${minYear}–${maxYear}`})`, maxYear };
  }
  if (maxYear !== null && maxYear <= 2010) {
    return { band: '2000s_dotcom_gfc', label: `2000s Era (${minYear === maxYear ? maxYear : `${minYear}–${maxYear}`})`, maxYear };
  }
  if (maxYear !== null && maxYear <= 2019) {
    return { band: '2010s_mobile_fintech', label: `2010s Era (${minYear === maxYear ? maxYear : `${minYear}–${maxYear}`})`, maxYear };
  }
  return {
    band: 'modern_2020s',
    label: maxYear ? `Modern Era (${minYear && minYear !== maxYear ? `${minYear}–${maxYear}` : maxYear})` : 'Contemporary / Unspecified Period',
    maxYear,
  };
}

const KNOWN_LOCATIONS: Array<{ re: RegExp; label: string }> = [
  { re: /\bdalal street|bse\b|दलाल स्ट्रीट/i, label: 'Dalal Street, Mumbai' },
  { re: /\breserve bank|\brbi\b|रिज़र्व बैंक|रिजर्व बैंक/i, label: 'RBI Headquarters, Mumbai' },
  { re: /\bwall street|nyse|वॉल स्ट्रीट/i, label: 'Wall Street, New York' },
  { re: /\bmumbai|bombay|मुंबई|बंबई/i, label: 'Mumbai' },
  { re: /\bdelhi|parliament|संसद|दिल्ली/i, label: 'New Delhi' },
  { re: /\bkolkata|calcutta|कोलकाता/i, label: 'Kolkata' },
  { re: /\bbengaluru|bangalore|बेंगलुरु/i, label: 'Bengaluru' },
  { re: /\blondon|bank of england|लंदन/i, label: 'London' },
  { re: /\btokyo|bank of japan|टोक्यो/i, label: 'Tokyo' },
  { re: /\bespoo|finland|nokia|फ़िनलैंड|फिनलैंड/i, label: 'Espoo, Finland' },
  { re: /\bsilicon valley|cupertino|palo alto|सिलिकॉन वैली/i, label: 'Silicon Valley' },
  { re: /\bstock exchange|trading floor|शेयर बाज़ार|ट्रेडिंग/i, label: 'Stock Exchange Floor' },
  { re: /\bboardroom|headquarters|मुख्यालय|बोर्डरूम/i, label: 'Corporate Boardroom' },
  { re: /\bvault|bullion|तिजोरी|गोल्ड वॉल्ट/i, label: 'Bullion Vault' },
  { re: /\bcourtroom|tribunal|अदालत|कोर्ट/i, label: 'Courtroom / Tribunal' },
  { re: /\bfactory|plant|refinery|फ़ैक्टरी|रिफ़ाइनरी/i, label: 'Industrial Facility' },
  { re: /\bchai|tapri|middle class home|kitchen|रसोई|घर|चाय/i, label: 'Everyday Home / Street' },
];

export function extractGroundedLocations(blueprint: MBScriptBlueprint): string[] {
  const found = new Set<string>();
  const textParts = [
    blueprint.title,
    blueprint.titleHinglish,
    blueprint.summary,
    blueprint.conceptBreakdownHi,
    ...(blueprint.scenes || []).map((s) => `${s.narrationLine || ''} ${s.imagePrompt || ''} ${s.secondaryImagePrompt || ''}`),
  ]
    .filter(Boolean)
    .join(' ');

  for (const loc of KNOWN_LOCATIONS) {
    if (loc.re.test(textParts)) {
      found.add(loc.label);
    }
  }
  return Array.from(found);
}

/**
 * Extracts structured character profiles from explicit JSON definitions and matched catalog entries.
 * Never injects unrelated generic protagonists when a story has no human subjects or has explicit definitions.
 */
export function extractStructuredCharacterProfiles(
  blueprint: MBScriptBlueprint
): StructuredCharacterProfile[] {
  const profiles: StructuredCharacterProfile[] = [];
  const seenIds = new Set<string>();

  // 1) Respect explicit characterProfiles array in uploaded story JSON when present
  const rawExplicit = (blueprint as MBScriptBlueprint & { characterProfiles?: unknown }).characterProfiles;
  if (Array.isArray(rawExplicit)) {
    for (const item of rawExplicit) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = String(obj.id || obj.name || '').trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_');
      const name = String(obj.name || obj.id || '').trim();
      if (!id || !name || seenIds.has(id)) continue;
      seenIds.add(id);
      profiles.push({
        id,
        name,
        identity: String(obj.identity || obj.role || name),
        role: String(obj.role || 'story_subject'),
        appearance: String(obj.appearance || 'Not specified in JSON'),
        clothing: String(obj.clothing || obj.wardrobe || 'Period-appropriate attire'),
        ageDescription: String(obj.ageDescription || obj.age || 'Unspecified'),
        physicalAttributes: String(obj.physicalAttributes || obj.features || 'Unspecified'),
        referenceImagePath: typeof obj.referenceImagePath === 'string' && obj.referenceImagePath.trim()
          ? obj.referenceImagePath.trim()
          : null,
        characterSeed: Number.isFinite(Number(obj.characterSeed)) && Number(obj.characterSeed) >= 0
          ? Math.round(Number(obj.characterSeed))
          : null,
        sceneSpecificInstructions: Array.isArray(obj.sceneSpecificInstructions)
          ? obj.sceneSpecificInstructions
              .map((entry) => {
                if (!entry || typeof entry !== 'object') return null;
                const e = entry as Record<string, unknown>;
                const idx = Number(e.sceneIndex);
                const note = String(e.note || '').trim();
                return Number.isFinite(idx) && note ? { sceneIndex: idx, note } : null;
              })
              .filter((x): x is { sceneIndex: number; note: string } => Boolean(x))
          : [],
        source: 'json_explicit',
      });
    }
  }

  // 2) Enrich from blueprint.characters using existing MB_EXTRA_CHARACTERS catalog (exact ID/name match only)
  const extraList = Array.isArray(MB_EXTRA_CHARACTERS) ? MB_EXTRA_CHARACTERS : [];
  for (const rawChar of blueprint.characters || []) {
    const clean = String(rawChar || '').trim();
    if (!clean) continue;
    const id = clean.toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    if (seenIds.has(id)) continue;

    // Skip abstract non-person concept tags
    if (/^(wall_street|dalal_street|market|inflation|gold|economy|bank|reserve|crisis|stock|nifty|sensex)$/i.test(id)) {
      continue;
    }

    const matched = extraList.find(
      (c) =>
        String(c.id || '').toLowerCase() === id ||
        String(c.name || '').toLowerCase() === clean.toLowerCase()
    );
    seenIds.add(id);

    if (matched) {
      profiles.push({
        id: String(matched.id),
        name: String(matched.name || clean),
        identity: String(matched.name || clean),
        role: String(matched.epithet || 'featured_character'),
        appearance: String(matched.visualSignature || 'Catalog documentary subject'),
        clothing: String(matched.attire || 'Consistent role-appropriate attire'),
        ageDescription: 'Consistent with catalog profile',
        physicalAttributes: String(matched.signatureProps || 'Preserve visual consistency across scenes'),
        referenceImagePath: null,
        characterSeed: null,
        sceneSpecificInstructions: [],
        source: 'catalog_matched',
      });
    } else {
      // Scene-derived lightweight stub so continuity audit can still track wardrobe/lighting
      const scenes = blueprint.scenes || [];
      const sceneNotes: Array<{ sceneIndex: number; note: string }> = [];
      scenes.forEach((sc, idx) => {
        const scText = `${sc.imagePrompt || ''} ${sc.secondaryImagePrompt || ''}`;
        if (scText.toLowerCase().includes(clean.replace(/_/g, ' ').toLowerCase())) {
          sceneNotes.push({ sceneIndex: idx + 1, note: 'Referenced directly in scene visual prompt' });
        }
      });
      profiles.push({
        id,
        name: clean.replace(/_/g, ' '),
        identity: clean.replace(/_/g, ' '),
        role: 'story_character',
        appearance: 'No explicit appearance block in JSON — preserve prompt description across scenes',
        clothing: 'Maintain consistent wardrobe per act',
        ageDescription: 'Unspecified',
        physicalAttributes: 'Unspecified',
        referenceImagePath: null,
        characterSeed: null,
        sceneSpecificInstructions: sceneNotes,
        source: 'scene_inferred',
      });
    }
  }

  return profiles;
}

const MODERN_ANACHRONISM_PATTERNS = [
  { re: /\bsmartphone|iphone|android phone|touchscreen|macbook|ipad\b/i, label: 'smartphone/tablet' },
  { re: /\bled billboard|neon hologram|digital stock ticker screen|4k monitor|flat[- ]?screen\b/i, label: 'modern LED/flat-screen display' },
  { re: /\bupi qr|qr code|cryptocurrency|bitcoin\b/i, label: 'modern digital payment/crypto' },
];

const WARDROBE_TOKENS = [
  'suit',
  'blazer',
  'saree',
  'kurta',
  't-shirt',
  'hoodie',
  'tuxedo',
  'uniform',
  'overcoat',
  'sweater',
  'shirt',
];

/**
 * Checks scene-to-scene continuity across wardrobe, historical period, location shifts, and lighting polarity.
 */
export function runContinuityAudit(
  blueprint: MBScriptBlueprint,
  profiles: StructuredCharacterProfile[] = extractStructuredCharacterProfiles(blueprint)
): ContinuityAuditReport {
  const scenes = blueprint.scenes || [];
  const period = detectHistoricalPeriodBand(blueprint);
  const detectedLocations = extractGroundedLocations(blueprint);
  const issues: ContinuityIssue[] = [];

  // 1. Historical period anachronism checks
  if (period.maxYear !== null && period.maxYear <= 2002) {
    scenes.forEach((sc, idx) => {
      const promptText = `${sc.imagePrompt || ''} ${sc.secondaryImagePrompt || ''}`;
      for (const pat of MODERN_ANACHRONISM_PATTERNS) {
        if (pat.re.test(promptText)) {
          issues.push({
            severity: 'warning',
            category: 'historical_period',
            sceneIndices: [idx + 1],
            message: `Possible anachronism in Scene ${idx + 1}: "${pat.label}" detected inside a ${period.label} story.`,
            recommendation: `Replace with period-authentic props for ${period.label} (e.g., paper ledgers, CRT monitors, rotary phones, newspaper broadsheets).`,
          });
        }
      }
    });
  }

  // 2. Wardrobe drift across consecutive scenes sharing the same character
  if (profiles.length > 0 && scenes.length >= 2) {
    const primaryWardrobeByChar = new Map<string, { sceneIndex: number; item: string }>();
    scenes.forEach((sc, idx) => {
      const promptLower = `${sc.imagePrompt || ''} ${sc.secondaryImagePrompt || ''}`.toLowerCase();
      const matchedItems = WARDROBE_TOKENS.filter((w) => new RegExp(`\\b${w}\\b`, 'i').test(promptLower));
      if (matchedItems.length === 0) return;

      for (const char of profiles) {
        const nameLower = char.name.toLowerCase();
        const appears =
          (sc.characters || []).some((c) => c.toLowerCase() === char.id.toLowerCase()) ||
          (nameLower.length >= 3 && promptLower.includes(nameLower));
        if (!appears) continue;
        const firstSeen = primaryWardrobeByChar.get(char.id);
        if (!firstSeen) {
          primaryWardrobeByChar.set(char.id, { sceneIndex: idx + 1, item: matchedItems[0] });
        } else if (!matchedItems.includes(firstSeen.item) && Math.abs(idx + 1 - firstSeen.sceneIndex) <= 2) {
          issues.push({
            severity: 'info',
            category: 'wardrobe',
            sceneIndices: [firstSeen.sceneIndex, idx + 1],
            message: `Wardrobe shift for "${char.name}" between Scene ${firstSeen.sceneIndex} (${firstSeen.item}) and Scene ${idx + 1} (${matchedItems[0]}).`,
            recommendation: `Confirm this outfit change is intentional (e.g. time jump); otherwise lock "${char.clothing}" in both scene prompts.`,
          });
        }
      }
    });
  }

  // 3. Lighting polarity contradiction inside the same act
  const isNight = (t: string) => /\b(midnight|dark night|rain-slicked night|sodium streetlamp|noir night|moonlit)\b/i.test(t);
  const isBrightDay = (t: string) => /\b(bright noon|midday sun|harsh daylight|sunny morning|clear blue sky)\b/i.test(t);

  for (let i = 1; i < scenes.length; i++) {
    const prev = scenes[i - 1];
    const curr = scenes[i];
    const sameAct = prev.actId && curr.actId && prev.actId === curr.actId;
    if (!sameAct) continue;
    const prevText = `${prev.imagePrompt || ''}`;
    const currText = `${curr.imagePrompt || ''}`;
    if ((isNight(prevText) && isBrightDay(currText)) || (isBrightDay(prevText) && isNight(currText))) {
      issues.push({
        severity: 'warning',
        category: 'lighting',
        sceneIndices: [i, i + 1],
        message: `Abrupt day/night lighting flip inside act "${curr.actId}" (Scenes ${i} → ${i + 1}).`,
        recommendation: 'Add a transition cue (e.g., dawn/dusk bridge or chapter card) or unify lighting temperature across the act.',
      });
    }
  }

  // 4. Location variety / missing grounding check
  if (scenes.length >= 4 && detectedLocations.length === 0) {
    issues.push({
      severity: 'info',
      category: 'location',
      sceneIndices: [],
      message: 'No grounded physical locations were detected in narration or prompts.',
      recommendation: 'Specify authentic story settings (city, room, landmark) in scene prompts to prevent generic repeating backgrounds.',
    });
  }

  // 5. Missing explicit appearance notes for named human characters
  const vagueChars = profiles.filter((p) => p.source === 'scene_inferred');
  if (vagueChars.length > 0) {
    issues.push({
      severity: 'info',
      category: 'character_identity',
      sceneIndices: [],
      message: `${vagueChars.length} character(s) lack explicit structured appearance/clothing profiles (${vagueChars.map((c) => c.name).slice(0, 3).join(', ')}).`,
      recommendation: 'Add `characterProfiles` in story JSON with age, clothing, and physical attributes for tighter cross-scene identity consistency.',
    });
  }

  const penalty = issues.reduce(
    (sum, item) => sum + (item.severity === 'blocker' ? 22 : item.severity === 'warning' ? 10 : 3),
    0
  );
  const score = Math.max(0, Math.min(100, 100 - penalty));

  return {
    score,
    periodLabel: period.label,
    detectedLocations,
    characterCount: profiles.length,
    issues,
    summary:
      issues.length === 0
        ? `Strong continuity (${score}/100) across ${period.label} and ${detectedLocations.length} location(s).`
        : `${score}/100 continuity — ${issues.filter((i) => i.severity === 'warning').length} warning(s), ${issues.filter((i) => i.severity === 'info').length} suggestion(s).`,
  };
}
