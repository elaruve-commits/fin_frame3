import {
  buildMultiPlatformSeoPack,
  roundDurationBucket,
  type MBEpic,
  type MBHookMood,
  type MBHookOption,
  type MBMoodThemeId,
  type MBPillar,
  type MBSceneBeat,
  type MBScriptBlueprint,
  type MBSourceType,
} from '../../../shared/mbRahasyaTypes';

export interface CuratedStorySeed {
  storyKey: string;
  epic: MBEpic;
  pillar: MBPillar;
  sourceType: MBSourceType;
  sourceRef: string;
  title: string;
  summary: string;
  characters: string[];
  defaultHookMood: MBHookMood;
  defaultTheme: MBMoodThemeId;
  script: MBScriptBlueprint;
}

export type FinAssetKey =
  | 'fin_builtin_wallstreet_hall'
  | 'fin_builtin_market_crash'
  | 'fin_builtin_gold_vault'
  | 'fin_builtin_mumbai_skyline'
  | 'fin_builtin_exec_boardroom'
  | 'fin_builtin_currency_archive'
  | 'fin_builtin_global_logistics'
  | 'fin_builtin_modern_tower';

export interface FinStoryTuple {
  /** Unique slug suffix */
  key: string;
  /** Target YouTube documentary length in minutes (12..20) */
  min: number;
  /** Historical year / era tag */
  year: string;
  /** Domain subjects (1-3 from mbExtraCharacters) */
  subj: string[];
  /** Primary visual theme */
  theme: MBMoodThemeId;
  /** Default hook mood */
  mood: MBHookMood;
  /** Source verification type */
  srcType: MBSourceType;
  /** Real verifiable source reference */
  srcRef: string;
  /** Primary title (Hindi Devanagari) */
  titleHi: string;
  /** Title in natural Roman Hinglish */
  titleHg: string;
  /** Crisp 1-2 line documentary summary */
  summary: string;
  /** Primary opening hook (Hindi Devanagari) */
  hookHi: string;
  /** Primary opening hook (Hinglish Roman) */
  hookHg: string;
  /** Act 2 setup: origin / context (Hindi) */
  setupHi: string;
  /** Act 2 setup (Hinglish) */
  setupHg: string;
  /** Act 3 mechanism / hidden game (Hindi) */
  mechHi: string;
  /** Act 3 mechanism (Hinglish) */
  mechHg: string;
  /** Act 4 twist / turning point (Hindi) */
  twistHi: string;
  /** Act 4 twist (Hinglish) */
  twistHg: string;
  /** Act 5 revelation / impact (Hindi) */
  revHi: string;
  /** Act 5 revelation (Hinglish) */
  revHg: string;
  /** Act 6 takeaway / lasting lesson (Hindi) */
  endHi: string;
  /** Act 6 takeaway (Hinglish) */
  endHg: string;
  /** Simple financial concept explanation (Hindi) */
  conceptHi: string;
  /** Simple financial concept explanation (Hinglish) */
  conceptHg: string;
  /** 2-3 verified factual anchors */
  facts: string[];
  /** Thumbnail concept headline (Hindi) */
  thumbHi: string;
  /** Thumbnail concept headline (Hinglish) */
  thumbHg: string;
  /** Thumbnail visual description */
  thumbVisual: string;
}

const ALL_GLOBAL_ASSETS: FinAssetKey[] = [
  'fin_builtin_wallstreet_hall',
  'fin_builtin_exec_boardroom',
  'fin_builtin_modern_tower',
  'fin_builtin_gold_vault',
  'fin_builtin_market_crash',
  'fin_builtin_global_logistics',
  'fin_builtin_currency_archive',
];

function isIndiaContext(subj: string[], epic: MBEpic, pillar: MBPillar): boolean {
  return epic === 'india' || subj.includes('indian_market') || pillar === 'india_finance';
}

function pickAssetsForStory(subj: string[], epic: MBEpic, pillar: MBPillar): FinAssetKey[] {
  const ordered: FinAssetKey[] = [];
  const indiaStory = isIndiaContext(subj, epic, pillar);
  const push = (k: FinAssetKey) => {
    if (k === 'fin_builtin_mumbai_skyline' && !indiaStory) return;
    if (!ordered.includes(k)) ordered.push(k);
  };
  if (indiaStory) {
    push('fin_builtin_mumbai_skyline');
  }
  if (pillar === 'scams_and_frauds' || pillar === 'market_crashes' || subj.includes('market_crash')) {
    push('fin_builtin_market_crash');
  }
  if (pillar === 'banking_and_currency' || pillar === 'generational_wealth' || subj.includes('central_bank')) {
    push('fin_builtin_gold_vault');
  }
  if (
    pillar === 'corporate_wars' ||
    pillar === 'corporate_empires' ||
    pillar === 'startups_entrepreneurs' ||
    pillar === 'billionaire_stories'
  ) {
    push('fin_builtin_exec_boardroom');
    push('fin_builtin_modern_tower');
    push('fin_builtin_global_logistics');
  }
  if (
    pillar === 'financial_history' ||
    pillar === 'hidden_money_truths' ||
    pillar === 'money_psychology' ||
    pillar === 'middle_class_money'
  ) {
    push('fin_builtin_currency_archive');
  }
  if (pillar === 'wealth_and_power' || pillar === 'rags_to_riches' || subj.includes('wall_street')) {
    push('fin_builtin_wallstreet_hall');
  }
  for (const k of ALL_GLOBAL_ASSETS) push(k);
  return ordered;
}

function buildTimestamps(totalMin: number): string[] {
  const clamped = Math.max(12, Math.min(20, Math.round(totalMin)));
  const shares = [0.09, 0.19, 0.21, 0.21, 0.18, 0.12];
  let curSec = 0;
  const totalSec = clamped * 60;
  const fmt = (s: number) => {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  };
  return shares.map((sh, i) => {
    const start = curSec;
    const end = i === shares.length - 1 ? totalSec : Math.min(totalSec, curSec + Math.round(totalSec * sh));
    curSec = end;
    return `${fmt(start)}–${fmt(end)}`;
  });
}

function pickCaption(line: string, maxWords = 8): string {
  const words = line
    .replace(/[।!?—–,:;]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  return words.slice(0, maxWords).join(' ');
}

function pickHighlights(line: string): string[] {
  const nums = line.match(/[\d,]+%?/g) || [];
  const words = line
    .replace(/[।!?—–,:;()[\]"'“”‘’]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 5);
  return Array.from(new Set([...nums.slice(0, 2), ...words.slice(0, 2)])).slice(0, 3);
}

function buildColorCue(theme: MBMoodThemeId): string {
  switch (theme) {
    case 'crisis_crimson':
      return 'Deep charcoal black background, sharp crimson accent bar, crisp white headline';
    case 'bullion_amber':
      return 'Obsidian vault shadow, brushed gold typography highlight, high contrast rim light';
    case 'reserve_emerald':
      return 'Institutional dark emerald tone, ivory headline text, clean monetary graph line';
    case 'dalal_indigo':
      return 'Mumbai twilight indigo palette, warm tungsten gold highlight, subtle skyline glow';
    case 'archive_slate':
      return 'Muted archival slate, aged ledger paper texture, antique brass label accent';
    default:
      return 'Wall Street obsidian navy, crisp white display text, subtle gold accent underline';
  }
}

function storyHash(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function extractPrimaryNumber(text: string): { value: number; display: string; unit?: string; label: string } | null {
  const m = text.match(/(\$|₹|€|£)?\s?(\d[\d.,]*)\s?(B|M|K|%|Cr|crore|billion|million|tonnes|टन|करोड़|बिलियन|साल|years?)?/i);
  if (!m) return null;
  const numStr = m[2].replace(/,/g, '');
  const numeric = Number(numStr);
  if (!Number.isFinite(numeric)) return null;
  const prefix = (m[1] || '').trim();
  const suffix = (m[3] || '').trim();
  const unit = `${prefix}${suffix}`.trim() || undefined;
  const isYear = !prefix && !suffix && /^(18|19|20)\d{2}$/.test(numStr);
  return {
    value: numeric,
    display: m[0].trim(),
    unit,
    label: isYear ? 'KEY YEAR' : 'KEY FIGURE',
  };
}

function estimateSpokenWordCount(scenes: MBSceneBeat[]): number {
  return scenes.reduce((sum, s) => {
    const line = String(s.narrationDevanagari || s.narrationLine || '').trim();
    return sum + (line ? line.split(/\s+/).filter(Boolean).length : 0);
  }, 0);
}

function shortSourceName(srcRef: string): string {
  const clean = String(srcRef || '').split(/[,;—–(]/)[0].trim();
  return clean.slice(0, 44) || 'आधिकारिक रिकॉर्ड';
}

function shortTitleAnchor(title: string, maxWords = 4): string {
  return String(title || '')
    .split(/[:—–]/)[0]
    .trim()
    .split(/\s+/)
    .slice(0, maxWords)
    .join(' ');
}

type NarrativeStructureId =
  | 'concise_case_file'
  | 'classic_arc'
  | 'forensic_reverse'
  | 'rival_showdown'
  | 'domino_cascade'
  | 'deep_audit';

interface BeatSpec {
  role: MBSceneBeat['role'];
  label: string;
  slot:
    | 'hook'
    | 'setup'
    | 'mystery'
    | 'twist'
    | 'reveal'
    | 'fact_anchor'
    | 'summary_bridge'
    | 'concept_deep'
    | 'cta';
}

const NARRATIVE_STRUCTURES: Record<NarrativeStructureId, BeatSpec[]> = {
  concise_case_file: [
    { role: 'hook', label: 'Flash Cold Open', slot: 'hook' },
    { role: 'setup', label: 'Core Setup', slot: 'setup' },
    { role: 'twist', label: 'The Inflection', slot: 'twist' },
    { role: 'reveal', label: 'Verified Verdict', slot: 'reveal' },
    { role: 'cta', label: 'Closing File', slot: 'cta' },
  ],
  classic_arc: [
    { role: 'hook', label: 'Cold Open', slot: 'hook' },
    { role: 'setup', label: 'The Origin', slot: 'setup' },
    { role: 'mystery', label: 'The Mechanism', slot: 'mystery' },
    { role: 'twist', label: 'The Fracture', slot: 'twist' },
    { role: 'reveal', label: 'The Fallout', slot: 'reveal' },
    { role: 'cta', label: 'Takeaway', slot: 'cta' },
  ],
  forensic_reverse: [
    { role: 'hook', label: 'Aftermath Open', slot: 'hook' },
    { role: 'reveal', label: 'The Headline Shock', slot: 'fact_anchor' },
    { role: 'mystery', label: 'Unwinding The Paper Trail', slot: 'mystery' },
    { role: 'setup', label: 'Where It Began', slot: 'setup' },
    { role: 'twist', label: 'Hidden Turning Point', slot: 'twist' },
    { role: 'reveal', label: 'Archive Verdict', slot: 'reveal' },
    { role: 'cta', label: 'Case Sign-Off', slot: 'cta' },
  ],
  rival_showdown: [
    { role: 'hook', label: 'High-Stakes Hook', slot: 'hook' },
    { role: 'setup', label: 'Opening Briefing', slot: 'summary_bridge' },
    { role: 'twist', label: 'First Strategic Shock', slot: 'twist' },
    { role: 'setup', label: 'Historical Context', slot: 'setup' },
    { role: 'mystery', label: 'The Financial Math', slot: 'mystery' },
    { role: 'reveal', label: 'Final Scoreboard', slot: 'reveal' },
    { role: 'cta', label: 'Next Matchup', slot: 'cta' },
  ],
  domino_cascade: [
    { role: 'hook', label: 'Trigger Moment', slot: 'hook' },
    { role: 'setup', label: 'Quiet Build-Up', slot: 'setup' },
    { role: 'mystery', label: 'Balance-Sheet Crack', slot: 'concept_deep' },
    { role: 'setup', label: 'Documented Evidence', slot: 'fact_anchor' },
    { role: 'twist', label: 'Chain Reaction', slot: 'twist' },
    { role: 'reveal', label: 'Systemic Impact', slot: 'reveal' },
    { role: 'mystery', label: 'How It Worked', slot: 'mystery' },
    { role: 'cta', label: 'Closing Perspective', slot: 'cta' },
  ],
  deep_audit: [
    { role: 'hook', label: 'Evidence Hook', slot: 'hook' },
    { role: 'setup', label: 'Executive Summary', slot: 'summary_bridge' },
    { role: 'mystery', label: 'Ledger Check', slot: 'concept_deep' },
    { role: 'twist', label: 'Critical Pivot', slot: 'twist' },
    { role: 'reveal', label: 'Audit Findings', slot: 'fact_anchor' },
    { role: 'setup', label: 'Origin Timeline', slot: 'setup' },
    { role: 'mystery', label: 'Underlying Engine', slot: 'mystery' },
    { role: 'reveal', label: 'Long-Term Reckoning', slot: 'reveal' },
    { role: 'cta', label: 'Archive Close', slot: 'cta' },
  ],
};

const STRUCTURE_KEYS: NarrativeStructureId[] = [
  'concise_case_file',
  'classic_arc',
  'forensic_reverse',
  'rival_showdown',
  'domino_cascade',
  'deep_audit',
];

const CAMERA_LENSES = [
  '35mm anamorphic wide tracking frame',
  '85mm shallow-depth editorial portrait lens',
  '50mm documentary prime eye-level framing',
  '24mm architectural low-angle perspective',
  '100mm macro tabletop optical close-up',
  'telephoto compressed skyline vista',
  'overhead flat-lay archival inspection shot',
  'handheld-feel verite corridor angle',
  'slow dolly-in symmetrical interior composition',
  'profile silhouette against backlit glass facade',
  'split-plane foreground-background depth shot',
  'elevated mezzanine crane overview',
];

const LIGHTING_MOODS = [
  'rain-streaked sodium streetlamp reflections',
  'cool fluorescent vault spill with amber edge light',
  'late-afternoon golden dust shafts through tall windows',
  'high-contrast tungsten desk lamp chiaroscuro',
  'overcast diffused newsprint daylight palette',
  'blue-hour twilight haze with warm interior windows',
  'crisp studio rim lighting over matte slate surface',
  'muted sepia-silver microfiche projection glow',
  'electric red-and-cobalt trading-floor screen reflections',
  'soft misty dawn horizon across harbor concrete',
  'dramatic top-down spotlight cutting through smoke-free darkness',
  'warm mahogany-and-brass library lamp illumination',
];

const MEDIUM_STYLES = [
  'Kodak Portra 400 archival film grain',
  'crisp modern medium-format editorial photography',
  '1990s photojournalism monochrome-tinted realism',
  'matte institutional magazine feature photography',
  'hyper-realistic 35mm cinema still frame',
  'subtle halftone-inspired historical press plate',
  'clean contemporary financial documentary still',
  'textured linen-bound archive museum photography',
  'stark minimalist architectural monograph shot',
  'natural ungraded cinema raw documentary frame',
];

const PILLAR_SETTINGS: Partial<Record<MBPillar, string[]>> = {
  scams_and_frauds: [
    'auditor desk stacked with bound ledgers and brass magnifying loupe',
    'empty offshore glass office after midnight with glowing monitors',
    'courthouse marble staircase holding sealed evidence briefcases',
    'dimly lit shredder room floor lined with numbered archive cartons',
  ],
  market_crashes: [
    'abandoned stock exchange pit littered with paper order tickets',
    'dark brokerage floor reflecting cascading ticker light strips',
    'wet financial district crosswalk beneath looming glass towers',
    'control room wall of monochrome index boards during after-hours halt',
  ],
  banking_and_currency: [
    'subterranean steel bullion vault door gleaming under warm lamps',
    'central bank marble rotunda echoing beside brass teller grilles',
    'historical mint press trays lined with uncirculated metal blanks',
    'treasury archive shelf holding leather-bound monetary rate books',
  ],
  india_finance: [
    'Dalal Street heritage stone facade under monsoon evening clouds',
    'Nariman Point promenade looking over misty Arabian Sea towers',
    'bustling Indian bazaar storefront displaying brass weighing scales',
    'Reserve archive reading room with ceiling fans and stacked registers',
  ],
  corporate_wars: [
    'twin rival skyscrapers facing across a rain-washed expressway',
    'glass-walled boardroom table set with competing architectural blueprints',
    'industrial factory loading bay humming beside parked freight trucks',
    'modern retail aisle bathed in stark overhead merchandising spotlights',
  ],
  startups_entrepreneurs: [
    'modest rented garage workshop cluttered with early hardware prototypes',
    'late-night coworking loft with sketched whiteboard wireframes',
    'compact server rack corridor blinking softly in cool indigo light',
    'small founders kitchen table holding coffee mugs and shipping labels',
  ],
  financial_history: [
    'antique wooden harbor quay crowded with merchant cargo crates',
    'candlelit seventeenth-century European counting-house alcove',
    'railway freight depot stretching into misty industrial sunrise',
    'museum glass vitrine displaying century-old bond certificates',
  ],
};

const DEFAULT_SETTINGS = [
  'quiet institutional archive hall lined with steel filing cabinets',
  'rainy metropolis transit station overlooking glowing tower silhouettes',
  'precision clockwork drafting table framed beside folded maps',
  'glass atrium reflecting morning clouds across polished granite',
];

function buildUniqueCta(t: FinStoryTuple, pillar: MBPillar, idx: number): { hi: string; hg: string } {
  const shortTitle = shortTitleAnchor(t.titleHi, 4);
  const shortHg = shortTitleAnchor(t.titleHg, 4);
  const srcShort = shortSourceName(t.srcRef);
  const pillarName = pillar.replace(/_/g, ' ');

  const templates: Array<{ hi: string; hg: string }> = [
    {
      hi: `${shortTitle} (${t.year}) का सबसे बड़ा मोड़ आपको कहाँ लगा? अपनी राय लिखें — ${srcShort} पर आधारित अगली पड़ताल जल्द।`,
      hg: `${shortTitle ? shortHg : t.year} (${t.year}) ka sabse bada mod aapko kahan laga? Apni rai likhein — ${srcShort} par based agli padtaal jald.`,
    },
    {
      hi: `क्या ${t.year} में कोई अलग फ़ैसला ${shortTitle} की तस्वीर बदल सकता था? बहस कमेंट्स में जारी रखें और चैनल से जुड़ें।`,
      hg: `Kya ${t.year} mein koi alag faisla ${shortHg} ki tasveer badal sakta tha? Bahas comments mein jaari rakhein aur channel se judein.`,
    },
    {
      hi: `${t.year} के ${shortTitle} मामले ने ${pillarName} के नियम हमेशा के लिए मोड़ दिए — ऐसी ही तथ्यपरक फ़ाइलों के लिए बने रहें।`,
      hg: `${t.year} ke ${shortHg} maamle ne ${pillarName} ke niyam hamesha ke liye mod diye — aisi hi tathyaparak files ke liye bane rahein.`,
    },
    {
      hi: `${srcShort} के हवाले से यह ${shortTitle} केस स्टडी यहीं समाप्त होती है; अगली केस फ़ाइल में एक नए दौर की जाँच होगी।`,
      hg: `${srcShort} ke hawale se yeh ${shortHg} case study yahin khatam hoti hai; agli case file mein ek naye daur ki jaanch hogi.`,
    },
    {
      hi: `${shortTitle} से जुड़ा सबसे अहम सबक आपके अनुसार क्या रहा? नीचे साझा करें — Finance ki files में अगला अध्याय इंतज़ार में है।`,
      hg: `${shortHg} se juda sabse aham sabak aapke anusaar kya raha? Neeche saajha karein — Finance ki files mein agla adhyay intezaar mein hai.`,
    },
    {
      hi: `इतिहास के ${t.year} पन्ने से निकली ${shortTitle} की यह दास्तान आपको कैसी लगी? अगली वास्तविक आर्थिक कहानी के लिए साथ जुड़े रहें।`,
      hg: `Itihaas ke ${t.year} panne se nikli ${shortHg} ki yeh dastaan aapko kaisi lagi? Agli vaastavik arthik kahani ke liye saath jude rahein.`,
    },
    {
      hi: `${t.year} में ${shortTitle} को देखते हुए क्या आज का सिस्टम ज़्यादा सतर्क है? अपनी समझ कमेंट्स में दर्ज करें।`,
      hg: `${t.year} mein ${shortHg} ko dekhte hue kya aaj ka system zyada satark hai? Apni samajh comments mein darj karein.`,
    },
    {
      hi: `${shortTitle} की ${t.year} टाइमलाइन से साफ़ है कि असली जोखिम काग़ज़ के हाशिये पर छिपता है — अगला विश्लेषण ज़रूर देखें।`,
      hg: `${shortHg} ki ${t.year} timeline se saaf hai ki asli jokhim kagaz ke haashiye par chhipta hai — agla vishleshan zaroor dekhein.`,
    },
    {
      hi: `तथ्यों पर आधारित ${shortTitle} (${t.year}) फाइल बंद हुई; अगर आप ${pillarName} केस और गहराई से समझना चाहते हैं तो नोटिफिकेशन ऑन रखें।`,
      hg: `Tathyon par based ${shortHg} (${t.year}) file band hui; agar aap ${pillarName} case aur gehrai se samajhna chahte hain toh notification on rakhein.`,
    },
    {
      hi: `${shortTitle} के इस ${t.year} अध्याय पर आपका क्या नज़रिया है? स्रोत: ${srcShort} — मिलते हैं अगली जांच में।`,
      hg: `${shortHg} ke is ${t.year} adhyay par aapka kya nazariya hai? Srot: ${srcShort} — milte hain agli jaanch mein.`,
    },
    {
      hi: `अगर आप उस ${t.year} के बोर्डरूम में होते तो ${shortTitle} पर क्या दांव लगाते? अपना तर्क नीचे लिखना न भूलें।`,
      hg: `Agar aap us ${t.year} ke boardroom mein hote toh ${shortHg} par kya daav lagate? Apna tark neeche likhna na bhulein.`,
    },
    {
      hi: `${shortTitle} (${t.year}) जैसी असली ऐतिहासिक फ़ाइलों को बिना शोर के समझने के लिए Finance ki files की सीरीज़ को फॉलो करें।`,
      hg: `${shortHg} (${t.year}) jaisi asli aitihaasik files ko bina shor ke samajhne ke liye Finance ki files ki series ko follow karein.`,
    },
  ];
  return templates[idx % templates.length];
}

function buildDiverseScenePrompt(params: {
  t: FinStoryTuple;
  pillar: MBPillar;
  role: MBSceneBeat['role'];
  slot: BeatSpec['slot'];
  sceneIdx: number;
  h: number;
}): string {
  const { t, pillar, role, slot, sceneIdx, h } = params;
  const settings = PILLAR_SETTINGS[pillar] || DEFAULT_SETTINGS;
  const setting = settings[(h + sceneIdx * 3) % settings.length];
  const lens = CAMERA_LENSES[(h + sceneIdx * 5) % CAMERA_LENSES.length];
  const light = LIGHTING_MOODS[(h + sceneIdx * 7) % LIGHTING_MOODS.length];
  const medium = MEDIUM_STYLES[(h + sceneIdx * 11) % MEDIUM_STYLES.length];
  const factSnippet = (t.facts[sceneIdx % Math.max(1, t.facts.length)] || t.summary)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);
  const srcHint = shortSourceName(t.srcRef).slice(0, 32);

  if (slot === 'hook') return t.thumbVisual;

  const subjectLine =
    slot === 'fact_anchor'
      ? `${t.year} evidentiary record spotlighting ${factSnippet}`
      : slot === 'concept_deep'
        ? `visual metaphor of ${t.titleHg} core economic mechanic (${t.year})`
        : slot === 'summary_bridge'
          ? `contextual panorama introducing ${t.titleHg} era (${t.year})`
          : role === 'setup'
            ? `early-era environment tracing ${t.titleHg} (${t.year})`
            : role === 'mystery'
              ? `structural clue inside ${srcHint} surrounding ${t.titleHg}`
              : role === 'twist'
                ? `pivotal rupture moment of ${t.titleHg} (${t.year})`
                : role === 'reveal'
                  ? `aftermath landscape following ${t.titleHg} (${t.year})`
                  : `quiet horizon closing frame inspired by ${t.titleHg} (${t.year})`;

  return `${lens} inside ${setting}, showing ${subjectLine}, ${light}, ${medium}, clean unlabelled surfaces, no text, no watermarks`;
}

export function buildFinStory(epic: MBEpic, pillar: MBPillar, t: FinStoryTuple): CuratedStorySeed {
  const assets = pickAssetsForStory(t.subj, epic, pillar);
  const h = storyHash(t.key);

  const structureId = STRUCTURE_KEYS[h % STRUCTURE_KEYS.length];
  const beatSpecs = NARRATIVE_STRUCTURES[structureId];
  const ctaObj = buildUniqueCta(t, pillar, h);
  const ctaHi = ctaObj.hi;
  const ctaHg = ctaObj.hg;

  const twistOpenersHi = [
    `${t.year} की यह फ़ाइल बताती है कि असली खेल कहीं और चल रहा था।`,
    `ज़्यादातर लोग ${t.titleHi} का केवल नतीजा देखते हैं, असली वजह नहीं।`,
    `काग़ज़ों पर सब शांत था, पर ${t.year} के भीतर कहानी कुछ और थी।`,
    `एक छोटे फ़ैसले ने ${t.titleHi} की पूरी दिशा बदल दी।`,
  ];
  const twistOpenersHg = [
    `${t.year} ki yeh file batati hai ki asal khel kahin aur chal raha tha.`,
    `Zyadatar log ${t.titleHg} ka sirf nateeja dekhte hain, asal wajah nahi.`,
    `Kagzon par sab shant tha, par ${t.year} ke bheetar kahani kuch aur thi.`,
    `Ek chhote faisle ne ${t.titleHg} ki poori disha badal di.`,
  ];
  const qOpenersHi = [
    `${t.year} में ऐसा क्या हुआ जिसने पूरे नियम ही बदल दिए?`,
    `${t.titleHi}: इस पूरे सिस्टम के पीछे का असली गणित क्या था?`,
    `अगर आप उस वक़्त फ़ैसले की कुर्सी पर होते, तो क्या चुनते?`,
    `${t.srcRef} के रिकॉर्ड इस सवाल का चौंकाने वाला जवाब देते हैं।`,
  ];
  const qOpenersHg = [
    `${t.year} mein aisa kya hua jisne poore niyam hi badal diye?`,
    `${t.titleHg}: is poore system ke peeche ka asal ganit kya tha?`,
    `Agar aap us waqt faisle ki kursi par hote, toh kya chunte?`,
    `${t.srcRef} ke record is sawaal ka chaunkane wala jawab dete hain.`,
  ];

  const vIdx = h % 4;
  const motionPool: MBSceneBeat['cameraMotion'][] = [
    'slow_push',
    'pan_right',
    'drift_up',
    'zoom_in_punch',
    'pan_left',
    'pull_out_reveal',
  ];
  const transitionPool: MBSceneBeat['transition'][] = [
    'fade',
    'dissolve',
    'fadeblack',
    'wipeleft',
    'smoothleft',
  ];
  const shotPool: MBSceneBeat['shotType'][] = [
    'establishing_wide',
    'hero_portrait',
    'artifact_detail',
    'dramatic_closeup',
    'duo_confrontation',
    'divine_reveal',
  ];
  const cropPool: MBSceneBeat['cropPreset'][] = [
    'full',
    'closeup_left',
    'detail_zoom',
    'closeup_center',
    'closeup_right',
  ];
  const mAt = (idx: number) => motionPool[(idx + h) % motionPool.length];
  const trAt = (idx: number) => transitionPool[(idx + (h >>> 3)) % transitionPool.length];

  const numHook = extractPrimaryNumber(t.hookHi) || extractPrimaryNumber(t.year);
  const numMech = extractPrimaryNumber(t.mechHi) || extractPrimaryNumber(t.conceptHi);
  const numRev = extractPrimaryNumber(t.revHi) || extractPrimaryNumber(t.facts[0] || '');

  const hooks: MBHookOption[] = [
    {
      index: 0,
      mood: t.mood,
      label: 'Primary Curiosity Hook',
      spokenLine: t.hookHi,
      spokenDevanagari: t.hookHi,
      spokenHinglish: t.hookHg,
      onScreenText: t.thumbHi,
      onScreenTextHinglish: t.thumbHg,
      highlightWords: pickHighlights(t.hookHi),
    },
    {
      index: 1,
      mood: 'twist',
      label: 'Archive Twist Angle',
      spokenLine: `${twistOpenersHi[vIdx]} ${t.twistHi}`,
      spokenDevanagari: `${twistOpenersHi[vIdx]} ${t.twistHi}`,
      spokenHinglish: `${twistOpenersHg[vIdx]} ${t.twistHg}`,
      onScreenText: t.thumbHi,
      onScreenTextHinglish: t.thumbHg,
      highlightWords: pickHighlights(t.twistHi),
    },
    {
      index: 2,
      mood: 'question',
      label: 'Viewer Perspective Angle',
      spokenLine: `${qOpenersHi[(vIdx + 1) % 4]} ${t.conceptHi}`,
      spokenDevanagari: `${qOpenersHi[(vIdx + 1) % 4]} ${t.conceptHi}`,
      spokenHinglish: `${qOpenersHg[(vIdx + 1) % 4]} ${t.conceptHg}`,
      onScreenText: t.thumbHi,
      onScreenTextHinglish: t.thumbHg,
      highlightWords: pickHighlights(t.conceptHi),
    },
  ];

  const buildNarrationForSlot = (slot: BeatSpec['slot']): { hi: string; hg: string } => {
    switch (slot) {
      case 'hook':
        return { hi: t.hookHi, hg: t.hookHg };
      case 'setup':
        return { hi: t.setupHi, hg: t.setupHg };
      case 'mystery':
        return {
          hi: structureId === 'classic_arc' ? `${t.mechHi} ${t.conceptHi}` : t.mechHi,
          hg: structureId === 'classic_arc' ? `${t.mechHg} ${t.conceptHg}` : t.mechHg,
        };
      case 'concept_deep':
        return {
          hi: `मूल सिद्धांत: ${t.conceptHi}`,
          hg: `Mool siddhant: ${t.conceptHg}`,
        };
      case 'fact_anchor': {
        const joinedFacts = t.facts.slice(0, 2).join(' ');
        return {
          hi: `${t.year} के मुख्य रिकॉर्ड (${shortSourceName(t.srcRef)}): ${joinedFacts}`,
          hg: `${t.year} ke mukhya record (${shortSourceName(t.srcRef)}): ${joinedFacts}`,
        };
      }
      case 'summary_bridge':
        return {
          hi: `${t.summary}`,
          hg: `${t.summary}`,
        };
      case 'twist':
        return { hi: t.twistHi, hg: t.twistHg };
      case 'reveal':
        return { hi: t.revHi, hg: t.revHg };
      case 'cta':
        return { hi: `${t.endHi} ${ctaHi}`, hg: `${t.endHg} ${ctaHg}` };
    }
  };

  const scenes: MBSceneBeat[] = beatSpecs.map((spec, idx) => {
    const narr = buildNarrationForSlot(spec.slot);
    const wordsInBeat = Math.max(12, narr.hi.split(/\s+/).filter(Boolean).length);
    const beatDurSec = Math.max(8, Math.round(wordsInBeat / 2.15));
    const numData =
      spec.slot === 'hook'
        ? numHook
        : spec.slot === 'mystery' || spec.slot === 'concept_deep'
          ? numMech
          : spec.slot === 'reveal' || spec.slot === 'fact_anchor'
            ? numRev
            : null;
    const visualCue = buildDiverseScenePrompt({
      t,
      pillar,
      role: spec.role,
      slot: spec.slot,
      sceneIdx: idx,
      h,
    });
    const showLowerThird = idx === 0 || idx === beatSpecs.length - 1 || idx % 2 === 1;
    return {
      sceneIndex: idx + 1,
      label: spec.label,
      role: spec.role,
      hookShift: idx === 1 || idx === Math.floor(beatSpecs.length / 2),
      durationSec: beatDurSec,
      narrationLine: narr.hi,
      narrationDevanagari: narr.hi,
      narrationHinglish: narr.hg,
      onScreenCaption: pickCaption(narr.hi, 8),
      onScreenCaptionHinglish: pickCaption(narr.hg, 8),
      captionHighlightWords: pickHighlights(narr.hi),
      visualCue: `${spec.label} (${t.year}): ${t.thumbHg}`,
      characters: t.subj,
      shotType: shotPool[(idx + h) % shotPool.length],
      cameraMotion: idx === beatSpecs.length - 1 ? 'pull_out_reveal' : mAt(idx),
      transition: idx === 0 || idx === beatSpecs.length - 1 ? 'fade' : trAt(idx),
      moodTheme: t.theme,
      cropPreset: cropPool[(idx + h) % cropPool.length],
      imageAssetKey: assets[idx % assets.length],
      imagePrompt: visualCue,
      overlays: {
        lowerThirds: showLowerThird
          ? {
              title: idx === beatSpecs.length - 1 ? 'Finance ki files' : spec.label,
              subtitle: idx === 0 ? t.year : idx === beatSpecs.length - 1 ? shortSourceName(t.srcRef) : t.thumbHg.slice(0, 48),
              sourceTag: idx === 0 ? shortSourceName(t.srcRef) : undefined,
              startSec: 1.0,
              durationSec: Math.min(4.8, Math.max(3.0, beatDurSec - 2)),
            }
          : undefined,
        dataGraphic: numData
          ? {
              type: 'timeline_callout',
              title: spec.slot === 'reveal' ? 'VERIFIED RECORD' : numData.label,
              dataPoints: [{ label: spec.label.slice(0, 18), value: numData.value }],
              unit: numData.unit,
              highlightNote: numData.display,
            }
          : undefined,
      },
    };
  });

  // Compute honest spoken duration matching the actual script word count (fixes 12-20 min vs ~1.3 min mismatch)
  const totalWords = estimateSpokenWordCount(scenes);
  const actualDurationSec = Math.max(60, Math.round(totalWords / 2.15));
  const actualTargetMinutes = Number((actualDurationSec / 60).toFixed(1));

  const seo = buildMultiPlatformSeoPack({
    title: t.titleHi,
    titleHinglish: t.titleHg,
    summary: t.summary,
    yearTag: t.year,
    epic,
    pillar,
    sourceType: t.srcType,
    sourceRef: t.srcRef,
    characters: t.subj,
    hookLine: t.hookHi,
    ctaLoopLine: ctaHi,
  });

  const script: MBScriptBlueprint = {
    title: t.titleHi,
    titleHinglish: t.titleHg,
    epic,
    pillar,
    sourceType: t.srcType,
    sourceRef: t.srcRef,
    language: 'hi',
    artStyle: 'cinematic_documentary',
    durationSec: roundDurationBucket(actualDurationSec),
    targetMinutes: actualTargetMinutes,
    yearTag: t.year,
    hookMood: t.mood,
    selectedHookIndex: 0,
    themeId: t.theme,
    characters: t.subj,
    hooks,
    ctaLoopLine: ctaHi,
    ctaLoopLineHinglish: ctaHg,
    conceptBreakdownHi: t.conceptHi,
    conceptBreakdownHinglish: t.conceptHg,
    realFacts: t.facts,
    thumbnailConcept: {
      visualScene: t.thumbVisual,
      headlineHi: t.thumbHi,
      headlineHinglish: t.thumbHg,
      emotionCue: t.mood,
      colorScheme: buildColorCue(t.theme),
    },
    seoTitle: seo.seoTitle,
    seoTitleHinglish: `${t.titleHg} | Finance ki files`,
    seoDescription: seo.seoDescription,
    seoDescriptionHinglish: `${t.summary}\n\nSource: ${t.srcRef}\n\n${ctaHg}`,
    hashtags: seo.hashtags,
    youtubeTags: seo.youtubeTags,
    socialSeo: seo.socialSeo,
    scenes,
    generator: 'curated_vault',
  };

  return {
    storyKey: `fin_${pillar}_${t.key}`,
    epic,
    pillar,
    sourceType: t.srcType,
    sourceRef: t.srcRef,
    title: t.titleHi,
    summary: t.summary,
    characters: t.subj,
    defaultHookMood: t.mood,
    defaultTheme: t.theme,
    script,
  };
}
