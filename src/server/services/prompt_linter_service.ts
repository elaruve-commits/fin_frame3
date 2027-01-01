import type { MBScriptBlueprint } from '../../shared/mbRahasyaTypes';

export type PromptLintSeverity = 'warn' | 'rewrite';

export interface PromptLintIssue {
  code:
    | 'indoor_outdoor_contradiction'
    | 'hallucination_prop_risk'
    | 'baked_text_directive'
    | 'historical_anachronism'
    | 'vague_empty_prompt';
  severity: PromptLintSeverity;
  message: string;
  matchedSpan?: string;
}

export interface PromptLintResult {
  status: 'clean' | 'flagged' | 'repaired';
  originalPrompt: string;
  sanitizedPrompt: string;
  wasModified: boolean;
  issues: PromptLintIssue[];
}

const OUTDOOR_STREET_RE =
  /\b(street\s+(?:vendor|stall|market|corner|bazaar)|chai\s+tapri|outdoor\s+(?:market|bazaar|street|plaza)|railway\s+station|highway\s+toll|roadside\s+cart|open[- ]?air\s+market|busy\s+indian\s+market)\b/i;

const INDOOR_FURNITURE_RE =
  /\b(mahogany\s+(?:desk|boardroom|conference\s+table)|office\s+(?:desk|cubicle|wall)|wall\s+calendar|fluorescent\s+(?:office\s+)?lights?|chandelier|leather\s+executive\s+chair|oak\s+bookcase|meeting\s+room)\b/i;

const HALLUCINATION_PROP_RULES: Array<{ pattern: RegExp; replacement: string; label: string }> = [
  {
    pattern: /\b(?:printed\s+)?newspaper(?:\s+front\s+page)?(?:\s+with\s+headlines?)?\b/gi,
    replacement: 'clean vintage brass scales and blank parchment dossier folder',
    label: 'newspaper front page',
  },
  {
    pattern: /\b(?:handwritten|open)\s+(?:accounting\s+)?(?:ledger|register|notebook|logbook)(?:\s+with\s+(?:numbers|entries|figures))?\b/gi,
    replacement: 'closed leather-bound archival binder with stitched edges',
    label: 'handwritten ledger with text/numbers',
  },
  {
    pattern: /\b(?:paper\s+)?(?:bank\s+)?receipts?(?:\s+with\s+(?:stamps|signatures|text))?\b/gi,
    replacement: 'sealed linen archive envelope with wax emblem and zero readable text',
    label: 'paper receipt with text/stamps',
  },
  {
    pattern: /\b(?:wall\s+)?calendar(?:\s+showing\s+dates|\s+with\s+numbers)?\b/gi,
    replacement: 'warm tungsten architectural wall clock face without numerals',
    label: 'wall calendar numerals',
  },
  {
    pattern: /\b(?:scrolling\s+)?stock\s+ticker(?:\s+board|\s+display|\s+screen)?\b/gi,
    replacement: 'glowing green and amber architectural light bars in deep shadows',
    label: 'scrolling stock ticker text',
  },
  {
    pattern: /\bblackboard\s+(?:with\s+)?(?:equations|numbers|writing)\b/gi,
    replacement: 'clean minimalist geometric chalk diagram lines without text',
    label: 'blackboard equations',
  },
];

const QUOTED_TEXT_DIRECTIVE_RE =
  /\b(?:texts?|headlines?|titles?|signs?|banners?|posters?|placards?|boards?|captions?|labels?)\s+(?:saying|reading|that\s+says?|with\s+words?)\s+["'“”][^"'“”]+["'“”]/gi;

const MODERN_TECH_RE = /\b(smartphone|iphone|qr\s*code|upi\s+app|macbook|ipad|tablet\s+screen)\b/i;

function extractYearNumber(yearTag?: string): number | null {
  const m = String(yearTag || '').match(/\b(1[6-9]\d{2}|20\d{2})\b/);
  return m ? Number(m[1]) : null;
}

/**
 * Inspects and cleanly repairs spatial contradictions, hallucination-prone text props,
 * baked-text directives, and historical anachronisms while returning original & sanitized versions transparently.
 */
export function lintShotPrompt(params: {
  prompt: string;
  slot?: string;
  sceneIndex?: number;
  yearTag?: string;
}): PromptLintResult {
  const originalPrompt = String(params.prompt || '').trim();
  const issues: PromptLintIssue[] = [];

  if (!originalPrompt) {
    return {
      status: 'flagged',
      originalPrompt: '',
      sanitizedPrompt: '',
      wasModified: false,
      issues: [
        {
          code: 'vague_empty_prompt',
          severity: 'warn',
          message: 'Shot prompt is empty.',
        },
      ],
    };
  }

  let working = originalPrompt;

  // 1. Detect indoor vs outdoor spatial contradiction (e.g. outdoor tea stall + mahogany office wall calendar)
  const outMatch = working.match(OUTDOOR_STREET_RE);
  const inMatch = working.match(INDOOR_FURNITURE_RE);
  if (outMatch && inMatch) {
    issues.push({
      code: 'indoor_outdoor_contradiction',
      severity: 'rewrite',
      message: `Spatial contradiction between outdoor setting ("${outMatch[0]}") and indoor prop ("${inMatch[0]}"). Harmonized scene to outdoor location.`,
      matchedSpan: `${outMatch[0]} + ${inMatch[0]}`,
    });
    working = working
      .replace(INDOOR_FURNITURE_RE, 'weathered wooden counter under warm canopy lighting')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // 2. Replace explicit quoted text directives that force AI generators to bake garbled letters
  const quotedMatch = working.match(QUOTED_TEXT_DIRECTIVE_RE);
  if (quotedMatch) {
    issues.push({
      code: 'baked_text_directive',
      severity: 'rewrite',
      message: `Removed explicit text-rendering directive (${quotedMatch[0]}) to prevent garbled glyphs.`,
      matchedSpan: quotedMatch[0],
    });
    working = working.replace(QUOTED_TEXT_DIRECTIVE_RE, 'clean surface with zero readable text');
  }

  // 3. Rewrite hallucination-prone text props (newspapers, receipts, ledgers, calendars) into safer physical props
  for (const rule of HALLUCINATION_PROP_RULES) {
    const m = working.match(rule.pattern);
    if (m) {
      issues.push({
        code: 'hallucination_prop_risk',
        severity: 'rewrite',
        message: `Replaced high-distortion text prop "${rule.label}" with safer physical documentary detail.`,
        matchedSpan: m[0],
      });
      working = working.replace(rule.pattern, rule.replacement);
    }
  }

  // 4. Historical anachronism check
  const yearNum = extractYearNumber(params.yearTag);
  if (yearNum && yearNum < 2005) {
    const modMatch = working.match(MODERN_TECH_RE);
    if (modMatch) {
      issues.push({
        code: 'historical_anachronism',
        severity: 'rewrite',
        message: `Replaced modern tech prop ("${modMatch[0]}") in pre-2005 historical setting (${yearNum}).`,
        matchedSpan: modMatch[0],
      });
      working = working.replace(MODERN_TECH_RE, 'analog brass rotary instrument');
    }
  }

  const sanitizedPrompt = working.replace(/\s+,/g, ',').replace(/\s+/g, ' ').trim();
  const wasModified = sanitizedPrompt !== originalPrompt;
  const status: PromptLintResult['status'] = wasModified
    ? 'repaired'
    : issues.length > 0
      ? 'flagged'
      : 'clean';

  return {
    status,
    originalPrompt,
    sanitizedPrompt,
    wasModified,
    issues,
  };
}

export interface ScriptPromptAuditEntry {
  sceneIndex: number;
  slot: string;
  lint: PromptLintResult;
}

export interface ScriptPromptAuditSummary {
  totalChecked: number;
  cleanCount: number;
  repairedCount: number;
  flaggedCount: number;
  entries: ScriptPromptAuditEntry[];
}

export function lintScriptPrompts(blueprint: MBScriptBlueprint): ScriptPromptAuditSummary {
  const entries: ScriptPromptAuditEntry[] = [];
  const scenes = blueprint.scenes || [];
  for (let idx = 0; idx < scenes.length; idx++) {
    const sc = scenes[idx];
    const sceneIndex = idx + 1;
    const slots: Array<{ slot: string; prompt: string }> = [];
    if (Array.isArray(sc.shots) && sc.shots.length > 0) {
      for (const sh of sc.shots) {
        if (sh.imagePrompt) {
          slots.push({ slot: String(sh.slot || 'A').toUpperCase(), prompt: sh.imagePrompt });
        }
      }
    } else {
      if (sc.imagePrompt) slots.push({ slot: 'A', prompt: sc.imagePrompt });
      if (sc.secondaryImagePrompt) slots.push({ slot: 'B', prompt: sc.secondaryImagePrompt });
    }
    for (const s of slots) {
      const lint = lintShotPrompt({
        prompt: s.prompt,
        slot: s.slot,
        sceneIndex,
        yearTag: blueprint.yearTag,
      });
      entries.push({ sceneIndex, slot: s.slot, lint });
    }
  }
  const cleanCount = entries.filter((e) => e.lint.status === 'clean').length;
  const repairedCount = entries.filter((e) => e.lint.status === 'repaired').length;
  const flaggedCount = entries.filter((e) => e.lint.status === 'flagged').length;
  return {
    totalChecked: entries.length,
    cleanCount,
    repairedCount,
    flaggedCount,
    entries,
  };
}
