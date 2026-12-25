/**
 * Resume bullet rewrite suggestion: the first feature path on the AI gateway
 * (see ai-gateway.ts). The deterministic rules below always produce the
 * suggestion when the gateway is disabled, out of budget or unavailable, so
 * the feature works identically with AI off — AI only ever improves wording,
 * and only when its output passes the same fact-preservation checks.
 *
 * Neither path invents facts: the deterministic rules only normalise form
 * (whitespace, bullet marker, capitalisation, first-person opener, a small
 * table of weak-opener verb forms), and AI output is rejected when the evaluation in
 * ai-evaluation.ts finds any fact absent from the original bullet.
 */

import { evaluateAiRewrite } from './ai-evaluation.js';
import type { AiCompletionResult, AiFallbackReason, AiGateway } from './ai-gateway.js';

const MAX_BULLET_CHARS = 600;
const MAX_SUGGESTION_CHARS = 300;

/** Weak openers whose gerund maps to a past-tense verb without changing meaning. */
const RESPONSIBLE_FOR_VERBS: Record<string, string> = {
  building: 'Built',
  creating: 'Created',
  designing: 'Designed',
  developing: 'Developed',
  handling: 'Handled',
  implementing: 'Implemented',
  leading: 'Led',
  maintaining: 'Maintained',
  managing: 'Managed',
  supporting: 'Supported',
  testing: 'Tested',
  writing: 'Wrote',
};

export type BulletRewriteSuggestion = {
  /** The suggested bullet, or null when the input has no usable text. */
  suggestion: string | null;
  source: 'ai' | 'deterministic';
  /** Present when the deterministic path was used because AI fell back. */
  fallbackReason?: AiFallbackReason | 'ai-output-rejected';
  /** Deterministic normalisations applied, when the deterministic path ran. */
  changes: string[];
  /**
   * Settled gateway cost of this suggestion in micro-USD: 0 when no provider
   * call was made, otherwise the gateway's honest settled amount (including
   * when AI output was rejected after a billed call).
   */
  costMicroUsd: number;
};

/**
 * Rules-only bullet normalisation. Pure and deterministic: same input, same
 * output, no network, no invented metrics, employers or outcomes.
 */
export function deterministicBulletRewrite(bullet: string): {
  suggestion: string | null;
  changes: string[];
} {
  const changes: string[] = [];
  if (typeof bullet !== 'string') return { suggestion: null, changes };
  let text = bullet.replace(/\s+/g, ' ').trim();
  if (text !== bullet.trim()) changes.push('normalised-whitespace');
  const withoutMarker = text.replace(/^[-•*·]\s*/, '');
  if (withoutMarker !== text) changes.push('removed-bullet-marker');
  text = withoutMarker;
  if (text === '' || text.length > MAX_BULLET_CHARS) return { suggestion: null, changes };

  const responsible = /^responsible for ([a-z]+)\b(.*)$/i.exec(text);
  const mappedVerb = responsible ? RESPONSIBLE_FOR_VERBS[responsible[1]!.toLowerCase()] : undefined;
  if (responsible && mappedVerb) {
    text = mappedVerb + responsible[2]!;
    changes.push('strengthened-opener');
  } else {
    const firstPerson = /^I\s+(?=[a-z])/i.exec(text);
    if (firstPerson) {
      text = text.slice(firstPerson[0].length);
      changes.push('removed-first-person');
    }
  }

  const capitalised = text.replace(/^[a-z]/, (letter) => letter.toUpperCase());
  if (capitalised !== text) changes.push('capitalised-opener');
  text = capitalised;

  // Resume bullets conventionally omit the final full stop; keep ellipses
  // and abbreviations (which end in a letter-plus-stop pattern we cannot
  // distinguish safely) untouched by only stripping after a long final word.
  if (/\w{3,}\.$/.test(text) && !/\b(?:etc|e\.g|i\.e)\.$/i.test(text)) {
    text = text.slice(0, -1);
    changes.push('removed-trailing-full-stop');
  }
  return { suggestion: text, changes };
}

/**
 * Accepts AI wording only when the deterministic hallucination evaluation
 * (ai-evaluation.ts) finds no invented number, date, contact detail, link,
 * named entity/technology or unsupported claim — the model may rephrase
 * facts, never add them.
 */
export function isAcceptableAiBullet(original: string, candidate: string): boolean {
  // A missing source supports nothing, and a missing candidate is never
  // acceptable; neither may throw on the gateway fallback path.
  if (typeof original !== 'string' || original.trim() === '') return false;
  if (typeof candidate !== 'string') return false;
  if (candidate.trim().length > MAX_SUGGESTION_CHARS) return false;
  return evaluateAiRewrite(original, candidate).acceptable;
}

const SYSTEM_PROMPT =
  'Rewrite one resume bullet point. Preserve every fact, number, name and ' +
  'technology exactly; invent nothing. Start with a strong past-tense verb. ' +
  'Return only the rewritten bullet, one line, at most 240 characters, no ' +
  'bullet marker, no trailing full stop.';

/**
 * Worst-case cost of the AI path for this bullet, for atomic quota
 * reservation before the call. Zero when the bullet has no usable text
 * (no provider call is made) or the gateway is disabled.
 */
export function bulletRewriteWorstCaseMicroUsd(
  bullet: string,
  gateway: Pick<AiGateway, 'worstCaseCostMicroUsd'>,
): number {
  const deterministic = deterministicBulletRewrite(bullet);
  if (deterministic.suggestion === null) return 0;
  return gateway.worstCaseCostMicroUsd({
    system: SYSTEM_PROMPT,
    prompt: deterministic.suggestion,
    maxOutputTokens: 160,
  });
}

/**
 * Suggests a rewrite through the gateway, falling back to the deterministic
 * rules whenever the gateway is disabled/unavailable/out of budget or its
 * output fails validation. The gateway is injected so tests (and the
 * disabled default) never make a paid call.
 */
export async function suggestBulletRewrite(
  bullet: string,
  gateway: Pick<AiGateway, 'complete'>,
): Promise<BulletRewriteSuggestion> {
  const deterministic = deterministicBulletRewrite(bullet);
  if (deterministic.suggestion === null)
    return {
      suggestion: null,
      source: 'deterministic',
      changes: deterministic.changes,
      costMicroUsd: 0,
    };

  let result: AiCompletionResult;
  try {
    result = await gateway.complete({
      feature: 'bullet-rewrite',
      system: SYSTEM_PROMPT,
      prompt: deterministic.suggestion,
      maxOutputTokens: 160,
      temperature: 0,
    });
  } catch {
    // The gateway contract is to return fallbacks, not throw; stay safe anyway.
    return {
      suggestion: deterministic.suggestion,
      source: 'deterministic',
      fallbackReason: 'unavailable',
      changes: deterministic.changes,
      costMicroUsd: 0,
    };
  }
  if (result.status === 'fallback')
    return {
      suggestion: deterministic.suggestion,
      source: 'deterministic',
      fallbackReason: result.reason,
      changes: deterministic.changes,
      costMicroUsd: result.usage.costMicroUsd,
    };
  const candidate = result.text.replace(/^[-•*·]\s*/, '').trim();
  if (!isAcceptableAiBullet(deterministic.suggestion, candidate))
    return {
      suggestion: deterministic.suggestion,
      source: 'deterministic',
      fallbackReason: 'ai-output-rejected',
      changes: deterministic.changes,
      costMicroUsd: result.usage.costMicroUsd,
    };
  return {
    suggestion: candidate,
    source: 'ai',
    changes: [],
    costMicroUsd: result.usage.costMicroUsd,
  };
}
