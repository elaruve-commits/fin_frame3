import type { MBSceneBeat } from './mbRahasyaTypes';
import type { MotionIconKind } from './scriptMotionGraphics';

const COMPARISON_STOPWORDS = new Set([
  'का', 'की', 'के', 'को', 'में', 'से', 'पर', 'ने', 'है', 'हैं', 'था', 'थी', 'थे',
  'और', 'तथा', 'या', 'कि', 'तो', 'भी', 'ही', 'एक', 'यह', 'वह', 'इस', 'उस', 'इन', 'उन',
  'लिए', 'हुआ', 'हुई', 'हुए', 'गया', 'गई', 'गये', 'रहा', 'रही', 'रहे', 'हो', 'कर',
  'the', 'a', 'an', 'of', 'in', 'on', 'to', 'for', 'with', 'is', 'was', 'are', 'were',
  'and', 'or', 'that', 'this', 'by', 'from', 'as', 'at', 'it', 'its',
]);

export function normalizeCopyComparisonText(text?: string): string {
  return String(text || '')
    .normalize('NFC')
    .replace(/[\u0966-\u096F]/g, (ch) => String(ch.charCodeAt(0) - 0x0966))
    .replace(/(\d),(\d)/g, '$1$2')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeCopyForComparison(text?: string): string[] {
  const norm = normalizeCopyComparisonText(text);
  if (!norm) return [];
  return norm
    .split(/\s+/)
    .filter((tok) => {
      if (!tok) return false;
      if (COMPARISON_STOPWORDS.has(tok)) return false;
      return /\d/.test(tok) || tok.length >= 2;
    });
}

export function computeTextTokenOverlap(a?: string, b?: string): {
  jaccard: number;
  containmentAInB: number;
  containmentBInA: number;
  maxContainment: number;
  substringMatch: boolean;
} {
  const normA = normalizeCopyComparisonText(a);
  const normB = normalizeCopyComparisonText(b);
  if (!normA || !normB) {
    return { jaccard: 0, containmentAInB: 0, containmentBInA: 0, maxContainment: 0, substringMatch: false };
  }
  const toksA = tokenizeCopyForComparison(a);
  const toksB = tokenizeCopyForComparison(b);
  const setA = new Set(toksA);
  const setB = new Set(toksB);
  const minToks = Math.min(setA.size, setB.size);
  const substringMatch =
    minToks >= 2 &&
    Math.min(normA.length, normB.length) >= 8 &&
    (normA.includes(normB) || normB.includes(normA));

  if (setA.size === 0 || setB.size === 0) {
    const exact = normA === normB;
    return {
      jaccard: exact ? 1 : 0,
      containmentAInB: exact ? 1 : 0,
      containmentBInA: exact ? 1 : 0,
      maxContainment: exact ? 1 : 0,
      substringMatch: exact,
    };
  }
  let shared = 0;
  for (const t of setA) {
    if (setB.has(t)) shared++;
  }
  const union = setA.size + setB.size - shared;
  const containmentAInB = shared / setA.size;
  const containmentBInA = shared / setB.size;
  return {
    jaccard: union > 0 ? shared / union : 0,
    containmentAInB,
    containmentBInA,
    maxContainment: Math.max(containmentAInB, containmentBInA),
    substringMatch,
  };
}

export function areTextsRedundant(a?: string, b?: string, threshold = 0.72): boolean {
  const normA = normalizeCopyComparisonText(a);
  const normB = normalizeCopyComparisonText(b);
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  const overlap = computeTextTokenOverlap(a, b);
  if (overlap.substringMatch) return true;
  return overlap.maxContainment >= threshold;
}

const TRAILING_DANGLING_CONNECTOR_RE =
  /\s+(?:और|तथा|कि|तो|या|एवं|क्योंकि|जबकि|लेकिन|मगर|परंतु|इसलिए|जिससे|का|की|के|को|में|से|पर|ने|एक|इस|उस|and|or|but|because|while|when|which|that|the|a|an|of|in|on|to|for|with)$/iu;

function cleanFragmentTail(raw: string): string {
  let out = raw
    .replace(/\s+/g, ' ')
    .replace(/[\s,;:—–\-]+$/g, '')
    .trim();
  for (let i = 0; i < 3; i++) {
    const next = out.replace(TRAILING_DANGLING_CONNECTOR_RE, '').replace(/[\s,;:—–\-]+$/g, '').trim();
    if (!next || next === out) break;
    out = next;
  }
  return out;
}

/**
 * Selects the longest sentence-safe (or clause-safe) prefix of `rawText` that satisfies `fits(candidate)`.
 * Never slices mid-word or leaves trailing connectors like "और", "का", "के", "में", "—".
 */
export function selectSentenceSafePrefix(
  rawText: string,
  fits: (candidate: string) => boolean
): { text: string; completeSentence: boolean } {
  const normalized = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return { text: '', completeSentence: true };
  if (fits(normalized)) {
    return { text: normalized, completeSentence: true };
  }

  // 1. Try complete sentences bounded by । / ! / ?
  const sentences = normalized
    .split(/(?<=[।!?])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length > 1) {
    let bestSentenceJoin = '';
    for (let k = 1; k <= sentences.length; k++) {
      const candidate = sentences.slice(0, k).join(' ').trim();
      if (fits(candidate)) {
        bestSentenceJoin = candidate;
      } else {
        break;
      }
    }
    if (bestSentenceJoin && bestSentenceJoin.length >= 10) {
      return { text: bestSentenceJoin, completeSentence: true };
    }
  }

  // 2. Try complete clauses within the first sentence
  const firstSentence = sentences[0] || normalized;
  const clauses = firstSentence
    .split(/(?<=;)\s+|\s+[—–]\s+|(?<=,)\s+|\s+(?=(?:लेकिन|मगर|क्योंकि|जबकि|ताकि|इसलिए|जिससे|और|तथा)\b)/iu)
    .map((c) => cleanFragmentTail(c.replace(/[।!?]+$/u, '')))
    .filter((c) => c.length >= 6);
  if (clauses.length > 1) {
    let bestClauseJoin = '';
    for (let m = 1; m <= clauses.length; m++) {
      const rawSlice = clauses.slice(0, m).join(', ').replace(/,\s*$/g, '').trim();
      const candidate = cleanFragmentTail(rawSlice);
      if (candidate && fits(candidate)) {
        bestClauseJoin = candidate;
      } else {
        break;
      }
    }
    if (bestClauseJoin && bestClauseJoin.length >= 10) {
      return { text: bestClauseJoin, completeSentence: false };
    }
  }

  // 3. Word-boundary fallback stripping trailing connectors cleanly
  const words = firstSentence.split(/\s+/).filter(Boolean);
  let bestWordJoin = words[0] || '';
  for (let w = words.length; w >= 2; w--) {
    const candidate = cleanFragmentTail(words.slice(0, w).join(' '));
    if (candidate && fits(candidate)) {
      bestWordJoin = candidate;
      break;
    }
  }
  return {
    text: cleanFragmentTail(bestWordJoin) || words.slice(0, 4).join(' '),
    completeSentence: false,
  };
}

const ROLE_CARD_KICKERS_HI: Record<MBSceneBeat['role'], string[]> = {
  hook: ['असली सवाल', 'मुख्य पहेली', 'सीधी बात'],
  setup: ['मुख्य संदर्भ', 'असली पृष्ठभूमि', 'आर्थिक आधार'],
  mystery: ['अंदर की परत', 'सिस्टम का पेंच', 'असली वजह'],
  twist: ['निर्णायक मोड़', 'असली झटका', 'बड़ा बदलाव'],
  reveal: ['असली खुलासा', 'सच्चाई का आंकड़ा', 'निष्कर्ष बिंदु'],
  cta: ['मुख्य सबक', 'याद रखने योग्य', 'अंतिम सीख'],
};

const ROLE_CARD_KICKERS_EN: Record<MBSceneBeat['role'], string[]> = {
  hook: ['CORE QUESTION', 'THE HOOK', 'KEY MYSTERY'],
  setup: ['KEY CONTEXT', 'BACKSTORY', 'THE SETUP'],
  mystery: ['INSIDE THE SYSTEM', 'HIDDEN LEVER', 'THE MECHANISM'],
  twist: ['TURNING POINT', 'CRITICAL SHIFT', 'THE INFLECTION'],
  reveal: ['THE REVEAL', 'HARD REALITY', 'CORE PROOF'],
  cta: ['KEY LESSON', 'BOTTOM LINE', 'FINAL TAKEAWAY'],
};

export function pickDistinctBoldCardSubLabel(params: {
  role: MBSceneBeat['role'];
  sceneIndex: number;
  isHindi: boolean;
  sceneLabel?: string;
  headline?: string;
  lowerThirdTitle?: string;
}): string {
  const pool = params.isHindi
    ? ROLE_CARD_KICKERS_HI[params.role] || ROLE_CARD_KICKERS_HI.setup
    : ROLE_CARD_KICKERS_EN[params.role] || ROLE_CARD_KICKERS_EN.setup;
  for (let offset = 0; offset < pool.length; offset++) {
    const candidate = pool[(params.sceneIndex + offset) % pool.length];
    if (
      !areTextsRedundant(candidate, params.sceneLabel, 0.55) &&
      !areTextsRedundant(candidate, params.headline, 0.55) &&
      !areTextsRedundant(candidate, params.lowerThirdTitle, 0.55)
    ) {
      return candidate;
    }
  }
  return params.isHindi ? 'मुख्य बिंदु' : 'KEY INSIGHT';
}

export interface SceneLayerCardCandidate {
  beatIndex: number;
  kind: 'bold_text_card' | 'icon_chart_beat';
  startSec: number;
  endSec: number;
  headline: string;
  sentiment: 'profit' | 'loss' | 'neutral';
  icon: MotionIconKind;
}

export interface AllocatedSceneLayerCard extends SceneLayerCardCandidate {
  subLabel?: string;
  statLabel?: string;
}

export interface SceneCopyAllocatorInput {
  sceneIndex: number;
  role: MBSceneBeat['role'];
  isHindi: boolean;
  isSplitFrame: boolean;
  hudShowsChapterBadge: boolean;
  sceneLabel?: string;
  spokenLine: string;
  displayCaption: string;
  lowerThird?: { title?: string; subtitle?: string } | null;
  candidateFactCallout?: string;
  candidateTakeaway?: string;
  candidateHighlightStat?: string;
  dataGraphic?: {
    title?: string;
    highlightNote?: string;
    dataPoints?: Array<{ label?: string; value: number | string }>;
  } | null;
  dataCardLabel?: string;
  ledgerCardLabel?: string;
  breakdownLabel?: string;
  layerCardCandidates: SceneLayerCardCandidate[];
}

export interface AllocatedSceneCopySlots {
  factCallout?: string;
  sceneTakeaway?: string;
  sceneHighlightStat?: string;
  boldCardSubLabel: string;
  layerCards: AllocatedSceneLayerCard[];
  dataCardSubLabel: string;
  ledgerSubLabel: string;
  breakdownSubLabel: string;
  suppressedReasons: string[];
}

function splitNarrationIntoDistinctClauses(spokenLine: string): string[] {
  return String(spokenLine || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[।.!?])\s+|;\s+|\s+[—–]\s+|,\s+|\s+(?=(?:इसलिए|लेकिन|मगर|क्योंकि|ताकि|जबकि)\b)/iu)
    .map((c) => cleanFragmentTail(c.replace(/[।.!?]+$/u, '')))
    .filter((c) => c.length >= 12 && c.length <= 76)
    .filter((c) => !/(?:सब्सक्राइब|subscribe|चैनल\s*को|bell\s*icon|बेल\s*आइकन|लाइक\s*करें)/iu.test(c));
}

/**
 * Pure per-scene copy-slot allocator & cross-layer deduplicator.
 * Ensures HUD chrome, caption, lower-third, तथ्य card, bold text cards,
 * icon callout cards, and breakdown backdrops do not echo identical text simultaneously.
 */
export function allocateSceneCopySlots(input: SceneCopyAllocatorInput): AllocatedSceneCopySlots {
  const suppressedReasons: string[] = [];
  const hasLowerThird = Boolean(input.lowerThird?.title?.trim());
  const hasDataGraphic = Boolean(input.dataGraphic?.dataPoints?.length);

  // 1. Floating तथ्य / FACT card on standard chrome
  let factCallout: string | undefined = input.candidateFactCallout?.trim() || undefined;
  if (factCallout) {
    if (hasLowerThird) {
      factCallout = undefined;
      suppressedReasons.push('factCallout:suppressed_by_lowerThird');
    } else if (hasDataGraphic) {
      factCallout = undefined;
      suppressedReasons.push('factCallout:suppressed_by_dataGraphic');
    } else if (
      (input.hudShowsChapterBadge && areTextsRedundant(factCallout, input.sceneLabel, 0.78)) ||
      areTextsRedundant(factCallout, input.dataGraphic?.title, 0.72)
    ) {
      factCallout = undefined;
      suppressedReasons.push('factCallout:suppressed_redundant_header');
    }
  }

  // 2. Highlight stat pill for split sidebar / icon callouts
  const rawStat = input.candidateHighlightStat?.trim() || undefined;
  const ltSub = input.lowerThird?.subtitle?.trim() || '';
  const ltTitle = input.lowerThird?.title?.trim() || '';
  const sceneHighlightStat =
    rawStat && (!hasLowerThird || !areTextsRedundant(rawStat, ltSub, 0.72))
      ? rawStat
      : rawStat && input.isSplitFrame
        ? rawStat
        : undefined;
  if (rawStat && !sceneHighlightStat) {
    suppressedReasons.push('sceneHighlightStat:suppressed_lowerThird_subtitle_echo');
  }

  // 3. Split-frame sidebar takeaway (keep non-empty for split frames unless completely identical to label+stat)
  let sceneTakeaway: string | undefined = input.candidateTakeaway?.trim() || undefined;
  if (sceneTakeaway && areTextsRedundant(sceneTakeaway, input.sceneLabel, 0.88)) {
    const altClause = splitNarrationIntoDistinctClauses(input.spokenLine).find(
      (c) => !areTextsRedundant(c, input.sceneLabel, 0.7) && !areTextsRedundant(c, rawStat, 0.7)
    );
    sceneTakeaway = altClause || sceneTakeaway;
  }

  // 4. Bold card subLabel (never blindly echo scene.label when HUD already displays it)
  const boldCardSubLabel = pickDistinctBoldCardSubLabel({
    role: input.role,
    sceneIndex: input.sceneIndex,
    isHindi: input.isHindi,
    sceneLabel: input.sceneLabel,
    lowerThirdTitle: ltTitle,
  });

  // 5. Layer cards (bold_text_card & icon_chart_beat) deduplication
  const narrationClauses = splitNarrationIntoDistinctClauses(input.spokenLine);
  const acceptedHeadlines: string[] = [];
  const usedCardStats: string[] = [];
  const layerCards: AllocatedSceneLayerCard[] = [];

  for (const cand of input.layerCardCandidates) {
    const blockedRefs = [
      input.displayCaption,
      ltTitle,
      input.dataGraphic?.title,
      ...acceptedHeadlines,
    ].filter((x): x is string => Boolean(x && x.trim()));
    // Note: on standard non-split scenes where factCallout sits persistently in chrome, avoid repeating factCallout in cards
    if (!input.isSplitFrame && factCallout) {
      blockedRefs.push(factCallout);
    }

    let chosenHeadline = cand.headline;
    const isHeadlineRedundant = (txt: string) =>
      blockedRefs.some((ref) => areTextsRedundant(txt, ref, 0.74));

    if (isHeadlineRedundant(chosenHeadline)) {
      const alt = narrationClauses.find(
        (c) =>
          !isHeadlineRedundant(c) &&
          !areTextsRedundant(c, input.sceneLabel, 0.75)
      );
      if (alt) {
        chosenHeadline = alt;
        suppressedReasons.push(`layerCard_${cand.beatIndex}:retargeted_duplicate_headline`);
      } else {
        suppressedReasons.push(`layerCard_${cand.beatIndex}:suppressed_redundant_headline`);
        continue;
      }
    }

    acceptedHeadlines.push(chosenHeadline);

    let cardSubLabel: string | undefined;
    let cardStatLabel: string | undefined;

    if (cand.kind === 'bold_text_card') {
      cardSubLabel = pickDistinctBoldCardSubLabel({
        role: input.role,
        sceneIndex: input.sceneIndex + layerCards.length,
        isHindi: input.isHindi,
        sceneLabel: input.sceneLabel,
        headline: chosenHeadline,
        lowerThirdTitle: ltTitle,
      });
    } else {
      const statCandidate = sceneHighlightStat || rawStat;
      const statIsDuplicate =
        !statCandidate ||
        areTextsRedundant(statCandidate, chosenHeadline, 0.58) ||
        (hasLowerThird &&
          (areTextsRedundant(statCandidate, ltTitle, 0.65) ||
            areTextsRedundant(statCandidate, ltSub, 0.65))) ||
        (!input.isSplitFrame && Boolean(factCallout) && areTextsRedundant(statCandidate, factCallout, 0.68)) ||
        usedCardStats.some((prev) => areTextsRedundant(statCandidate, prev, 0.78));

      if (!statIsDuplicate && statCandidate) {
        cardStatLabel = statCandidate;
        usedCardStats.push(statCandidate);
      } else if (statCandidate) {
        suppressedReasons.push(`layerCard_${cand.beatIndex}:suppressed_duplicate_statLabel`);
      }
    }

    layerCards.push({
      ...cand,
      headline: chosenHeadline,
      subLabel: cardSubLabel,
      statLabel: cardStatLabel,
    });
  }

  // 6. Breakdown / Data / Ledger backdrop subLabels (never mirror own label or persistent chrome fact/chapter)
  const rawDataSub =
    !input.isSplitFrame && factCallout
      ? sceneTakeaway && !areTextsRedundant(sceneTakeaway, factCallout, 0.72)
        ? sceneTakeaway
        : ''
      : factCallout || sceneTakeaway || '';
  const dataCardSubLabel =
    rawDataSub &&
    !areTextsRedundant(rawDataSub, input.dataCardLabel, 0.68) &&
    !areTextsRedundant(rawDataSub, input.sceneLabel, 0.78) &&
    !areTextsRedundant(rawDataSub, input.displayCaption, 0.68)
      ? rawDataSub
      : '';

  const rawLedgerSub = sceneHighlightStat || '';
  const ledgerSubLabel =
    rawLedgerSub &&
    !areTextsRedundant(rawLedgerSub, input.ledgerCardLabel, 0.65) &&
    !areTextsRedundant(rawLedgerSub, ltSub, 0.72) &&
    !areTextsRedundant(rawLedgerSub, input.displayCaption, 0.75)
      ? rawLedgerSub
      : '';

  const rawBreakdownSub =
    (!input.isSplitFrame && factCallout ? '' : factCallout || sceneTakeaway || '');
  const breakdownSubLabel =
    rawBreakdownSub &&
    !areTextsRedundant(rawBreakdownSub, input.breakdownLabel, 0.68) &&
    !areTextsRedundant(rawBreakdownSub, input.sceneLabel, 0.78) &&
    !areTextsRedundant(rawBreakdownSub, input.displayCaption, 0.68)
      ? rawBreakdownSub
      : '';

  return {
    factCallout,
    sceneTakeaway,
    sceneHighlightStat,
    boldCardSubLabel,
    layerCards,
    dataCardSubLabel,
    ledgerSubLabel,
    breakdownSubLabel,
    suppressedReasons,
  };
}
