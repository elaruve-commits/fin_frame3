/**
 * Pure, deterministic semantic & lexical duplicate detector for documentary stories.
 * Evaluates candidate stories against historical catalog entries using multi-signal
 * overlap: shared named entities/years, character 3-gram cosine (Devanagari/Hinglish
 * safe), title/hook/narration token Jaccard, CTA recycling, and prompt similarity.
 */

export interface SemanticStoryRecord {
  id?: string | number;
  storyKey?: string;
  title: string;
  titleHinglish?: string;
  yearTag?: string;
  hookText?: string;
  narrationText?: string;
  ctaText?: string;
  imagePromptsText?: string;
}

export interface SemanticDuplicateMatch {
  severity: 'exact' | 'high' | 'medium';
  matchedId?: string | number;
  matchedKey?: string;
  matchedTitle: string;
  compositeScore: number; // 0..1
  titleSim: number;
  hookSim: number;
  narrationSim: number;
  entityOverlap: number;
  ctaExactMatch: boolean;
  promptSim: number;
  sharedEntities: string[];
  reasons: string[];
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'after', 'before',
  'how', 'why', 'what', 'when', 'who', 'was', 'were', 'are', 'is', 'in', 'on', 'at', 'of',
  'to', 'a', 'an', 'by', 'as', 'or', 'no', 'not', 'but', 'its', 'their', 'about',
  'का', 'की', 'के', 'में', 'से', 'को', 'ने', 'पर', 'और', 'है', 'हैं', 'था', 'थे', 'थी',
  'एक', 'यह', 'वह', 'जो', 'तो', 'भी', 'ही', 'कर', 'किया', 'कैसे', 'क्यों', 'क्या', 'जब',
  'तक', 'लिए', 'साथ', 'बाद', 'पहले', 'अपना', 'अपने', 'अपनी', 'हुआ', 'हुई', 'हुए', 'गया',
  'गई', 'गए', 'कहानी', 'असली', 'सच्ची', 'फाइनेंस', 'files', 'finance', 'ki', 'ka', 'ke',
  'mein', 'ne', 'se', 'ko', 'par', 'aur', 'hai', 'tha', 'ek', 'yeh', 'woh', 'kaise', 'kyun',
]);

export function normalizeText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeWords(text: string): Set<string> {
  const clean = normalizeText(text);
  const out = new Set<string>();
  for (const tok of clean.split(' ')) {
    if (tok.length < 3) continue;
    if (STOPWORDS.has(tok)) continue;
    out.add(tok);
  }
  return out;
}

export function jaccardSets(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) {
    if (b.has(x)) inter++;
  }
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

export function charNgramCosine(a: string, b: string, n = 3): number {
  const sa = normalizeText(a).replace(/\s+/g, '_');
  const sb = normalizeText(b).replace(/\s+/g, '_');
  if (sa.length < n || sb.length < n) return 0;
  const count = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i <= s.length - n; i++) {
      const g = s.slice(i, i + n);
      m.set(g, (m.get(g) ?? 0) + 1);
    }
    return m;
  };
  const ma = count(sa);
  const mb = count(sb);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [, va] of ma) normA += va * va;
  for (const [, vb] of mb) normB += vb * vb;
  for (const [k, va] of ma) {
    const vb = mb.get(k);
    if (vb) dot += va * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

/**
 * Extracts high-signal entities (4-digit years, acronyms, numbers, Romanized names,
 * and distinctive long Devanagari/Latin tokens) to detect topic-level duplicates
 * even when headlines are paraphrased differently across scripts.
 */
export function extractStoryEntities(rec: SemanticStoryRecord): Set<string> {
  const raw = `${rec.title || ''} ${rec.titleHinglish || ''} ${rec.yearTag || ''} ${(rec.hookText || '').slice(0, 260)}`;
  const entities = new Set<string>();

  // 4-digit historical years
  for (const m of raw.matchAll(/\b(1[6-9]\d{2}|20[0-3]\d)\b/g)) {
    entities.add(`yr:${m[1]}`);
  }
  // Uppercase acronyms & brands (UPI, RBI, SEC, SEBI, LTCM, Enron, etc.)
  for (const m of raw.matchAll(/\b([A-Z]{2,6})\b/g)) {
    const low = m[1].toLowerCase();
    if (!STOPWORDS.has(low) && low !== 'the' && low !== 'and') {
      entities.add(`ac:${low}`);
    }
  }
  // Distinctive Latin words from titleHinglish / title (>= 5 chars)
  const latinTitle = `${rec.titleHinglish || ''} ${rec.title || ''}`.match(/[A-Za-z]{5,}/g) || [];
  for (const w of latinTitle) {
    const low = w.toLowerCase();
    if (!STOPWORDS.has(low)) {
      entities.add(`en:${low}`);
    }
  }
  // Distinctive Devanagari nouns (>= 4 chars)
  const devTitle = `${rec.title || ''}`.match(/[\u0900-\u097F]{4,}/g) || [];
  for (const w of devTitle) {
    if (!STOPWORDS.has(w)) {
      entities.add(`hi:${w}`);
    }
  }
  return entities;
}

export function compareStoryPair(
  candidate: SemanticStoryRecord,
  existing: SemanticStoryRecord
): SemanticDuplicateMatch {
  const candNormTitle = normalizeText(candidate.title);
  const exNormTitle = normalizeText(existing.title);
  const isExactTitle = Boolean(candNormTitle && candNormTitle === exNormTitle);

  const candTitleTokens = tokenizeWords(`${candidate.title} ${candidate.titleHinglish || ''}`);
  const exTitleTokens = tokenizeWords(`${existing.title} ${existing.titleHinglish || ''}`);
  const titleTokSim = jaccardSets(candTitleTokens, exTitleTokens);
  const titleCharSim = Math.max(
    charNgramCosine(candidate.title, existing.title),
    candidate.titleHinglish && existing.titleHinglish
      ? charNgramCosine(candidate.titleHinglish, existing.titleHinglish)
      : 0
  );
  const titleSim = Number(Math.max(titleTokSim, titleCharSim * 0.85).toFixed(4));

  const hookSim = Number(
    Math.max(
      jaccardSets(tokenizeWords(candidate.hookText || ''), tokenizeWords(existing.hookText || '')),
      charNgramCosine(candidate.hookText || '', existing.hookText || '') * 0.8
    ).toFixed(4)
  );
  const narrationSim = Number(
    jaccardSets(
      tokenizeWords(candidate.narrationText || ''),
      tokenizeWords(existing.narrationText || '')
    ).toFixed(4)
  );
  const promptSim = Number(
    jaccardSets(
      tokenizeWords(candidate.imagePromptsText || ''),
      tokenizeWords(existing.imagePromptsText || '')
    ).toFixed(4)
  );

  const candEnt = extractStoryEntities(candidate);
  const exEnt = extractStoryEntities(existing);
  const sharedEntities: string[] = [];
  for (const e of candEnt) {
    if (exEnt.has(e)) sharedEntities.push(e);
  }
  const entityOverlap = Number(jaccardSets(candEnt, exEnt).toFixed(4));

  const candCta = normalizeText(candidate.ctaText || '');
  const exCta = normalizeText(existing.ctaText || '');
  const ctaExactMatch = Boolean(candCta && candCta.length >= 24 && candCta === exCta);

  const compositeScore = Number(
    Math.min(
      1,
      isExactTitle
        ? 1
        : titleSim * 0.30 +
            entityOverlap * 0.25 +
            hookSim * 0.20 +
            narrationSim * 0.20 +
            promptSim * 0.05
    ).toFixed(4)
  );

  const reasons: string[] = [];
  if (isExactTitle) reasons.push('exact_title_match');
  if (titleSim >= 0.45) reasons.push(`similar_title:${titleSim}`);
  if (hookSim >= 0.32) reasons.push(`similar_hook:${hookSim}`);
  if (narrationSim >= 0.28) reasons.push(`similar_narration:${narrationSim}`);
  if (sharedEntities.length >= 2 && entityOverlap >= 0.22) {
    reasons.push(`shared_entities:${sharedEntities.slice(0, 4).join(',')}`);
  }
  if (ctaExactMatch) reasons.push('identical_cta');
  if (promptSim >= 0.60) reasons.push(`similar_image_prompts:${promptSim}`);

  const sharedYearAndName =
    sharedEntities.some((e) => e.startsWith('yr:')) &&
    sharedEntities.some((e) => e.startsWith('en:') || e.startsWith('ac:') || e.startsWith('hi:'));

  let severity: SemanticDuplicateMatch['severity'] = 'medium';
  if (isExactTitle) {
    severity = 'exact';
  } else if (
    compositeScore >= 0.48 ||
    titleSim >= 0.58 ||
    (sharedYearAndName && (hookSim >= 0.24 || narrationSim >= 0.20))
  ) {
    severity = 'high';
  }

  return {
    severity,
    matchedId: existing.id,
    matchedKey: existing.storyKey,
    matchedTitle: existing.title,
    compositeScore,
    titleSim,
    hookSim,
    narrationSim,
    entityOverlap,
    ctaExactMatch,
    promptSim,
    sharedEntities,
    reasons,
  };
}

/**
 * Finds semantic or lexical duplicates of `candidate` against a historical corpus.
 * Sorted highest composite score first.
 */
export function detectSemanticDuplicates(
  candidate: SemanticStoryRecord,
  history: SemanticStoryRecord[],
  options?: { minScore?: number; maxResults?: number }
): SemanticDuplicateMatch[] {
  const minScore = options?.minScore ?? 0.28;
  const maxResults = options?.maxResults ?? 5;
  const matches: SemanticDuplicateMatch[] = [];

  for (const existing of history) {
    if (candidate.storyKey && existing.storyKey && candidate.storyKey === existing.storyKey) {
      continue;
    }
    if (candidate.id !== undefined && existing.id !== undefined && candidate.id === existing.id) {
      continue;
    }
    const m = compareStoryPair(candidate, existing);
    const sharedYearAndName =
      m.sharedEntities.some((e) => e.startsWith('yr:')) &&
      m.sharedEntities.some((e) => e.startsWith('en:') || e.startsWith('ac:') || e.startsWith('hi:'));
    if (
      m.severity === 'exact' ||
      m.compositeScore >= minScore ||
      m.titleSim >= 0.45 ||
      (sharedYearAndName && (m.hookSim >= 0.20 || m.narrationSim >= 0.18))
    ) {
      matches.push(m);
    }
  }

  matches.sort((a, b) => b.compositeScore - a.compositeScore);
  return matches.slice(0, maxResults);
}

/**
 * Measures batch-level structural, CTA, and semantic diversity across a set of stories.
 */
export function checkStoryBatchDiversity(stories: Array<SemanticStoryRecord & { roleSequence?: string; sceneCount?: number }>): {
  total: number;
  uniqueRoleSequences: number;
  uniqueSceneCounts: number[];
  uniqueCtas: number;
  repeatedCtaCount: number;
  highDuplicatePairs: Array<{ a: string; b: string; score: number; reasons: string[] }>;
} {
  const roleSeqs = new Set<string>();
  const sceneCounts = new Set<number>();
  const ctas = new Map<string, number>();
  const highDuplicatePairs: Array<{ a: string; b: string; score: number; reasons: string[] }> = [];

  for (const s of stories) {
    if (s.roleSequence) roleSeqs.add(s.roleSequence);
    if (typeof s.sceneCount === 'number') sceneCounts.add(s.sceneCount);
    const normCta = normalizeText(s.ctaText || '');
    if (normCta) ctas.set(normCta, (ctas.get(normCta) ?? 0) + 1);
  }
  let repeatedCtaCount = 0;
  for (const [, count] of ctas) {
    if (count > 1) repeatedCtaCount += count - 1;
  }

  for (let i = 0; i < stories.length; i++) {
    for (let j = i + 1; j < stories.length; j++) {
      const m = compareStoryPair(stories[i], stories[j]);
      if (m.severity === 'exact' || m.severity === 'high') {
        highDuplicatePairs.push({
          a: stories[i].storyKey || stories[i].title,
          b: stories[j].storyKey || stories[j].title,
          score: m.compositeScore,
          reasons: m.reasons,
        });
      }
    }
  }

  return {
    total: stories.length,
    uniqueRoleSequences: roleSeqs.size,
    uniqueSceneCounts: Array.from(sceneCounts).sort((a, b) => a - b),
    uniqueCtas: ctas.size,
    repeatedCtaCount,
    highDuplicatePairs,
  };
}
