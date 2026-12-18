/**
 * Disabled-by-default AI gateway (OpenRouter) with a hard US$1 total cap.
 *
 * Safety model, in order:
 * 1. Nothing calls a model unless `AI_GATEWAY_ENABLED=true` AND every required
 *    setting validates. A present `OPENROUTER_API_KEY` alone never enables
 *    anything, and any invalid setting fails closed to "disabled" (the
 *    invalid variable names are reported, never their values).
 * 2. Before any request, the worst-case cost (conservative prompt-token
 *    estimate + full output-token allowance, for every allowed attempt) is
 *    reserved against an in-process budget ledger capped at US$1 total.
 *    If the reservation does not fit, no request is made.
 * 3. Requests pin OpenRouter provider routing to zero-data-retention
 *    endpoints that do not collect data (`provider: { zdr: true,
 *    data_collection: 'deny' }`). If no such endpoint can serve the model,
 *    the request fails and the caller falls back deterministically; routing
 *    is never relaxed to make a call succeed.
 * 4. Actual provider-reported cost (`usage.cost`) settles the reservation.
 *    When cost is missing, or an attempt may have been billed without a
 *    usable response (timeout, network failure, 5xx), the conservative
 *    estimate is charged instead, so accounting never understates spend.
 * 5. Logs and usage records carry metadata only (feature, model, outcome,
 *    token counts, cost, lengths). Prompt and response text are never logged
 *    unless the caller explicitly opts into redacted previews.
 *
 * The ledger is in-process: it cannot see spend from other processes or from
 * before a restart. The operator must therefore also set a US$1 total limit
 * on the OpenRouter key itself (the provider-side backstop), and may seed
 * already-spent budget with `AI_BUDGET_SPENT_USD` after a restart. A durable
 * multi-instance ledger is future work; until then the key limit is the
 * guarantee that total spend cannot exceed US$1.
 *
 * Environment (names only; see docs/operations/AI-GATEWAY.md):
 * - `AI_GATEWAY_ENABLED` — unset/`false` (default) disables; only `true` enables.
 * - `OPENROUTER_API_KEY`, `AI_MODEL` — required when enabled.
 * - `AI_INPUT_PRICE_USD_PER_MILLION_TOKENS`,
 *   `AI_OUTPUT_PRICE_USD_PER_MILLION_TOKENS` — required when enabled, so the
 *   worst case can be reserved before calling. Zero prices are accepted only
 *   for `:free` models.
 * - `AI_TOTAL_BUDGET_USD` — optional, default `1`, must be in (0, 1].
 * - `AI_BUDGET_SPENT_USD` — optional seed of prior spend, default `0`.
 * - `AI_REQUEST_TIMEOUT_MS` (1000–60000, default 15000),
 *   `AI_MAX_RETRIES` (0–2, default 1),
 *   `AI_MAX_OUTPUT_TOKENS` (16–1024, default 256).
 */

const MICRO_USD_PER_USD = 1_000_000;

/** Absolute ceiling for AI spend: US$1 total, in micro-USD. Config cannot raise it. */
export const AI_GATEWAY_HARD_CAP_MICRO_USD = MICRO_USD_PER_USD;

/** The only endpoint this gateway will ever call. */
export const OPENROUTER_CHAT_COMPLETIONS_URL = 'https://openrouter.ai/api/v1/chat/completions';

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_MAX_OUTPUT_TOKENS = 256;
const MAX_PROMPT_CHARS = 8_000;
const MAX_RESPONSE_CHARS = 65_536;
const MAX_CONTENT_CHARS = 16_000;
const MAX_BACKOFF_MS = 5_000;
const FEATURE_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~:/-]{0,127}$/;

/** Why a completion fell back instead of returning model text. */
export type AiFallbackReason =
  | 'disabled'
  | 'invalid-config'
  | 'invalid-request'
  | 'input-too-large'
  | 'budget-exhausted'
  | 'unavailable'
  | 'timeout'
  | 'provider-error'
  | 'invalid-response';

/** Validated gateway configuration. The disabled form names bad variables, never values. */
export type AiGatewayConfig =
  | {
      enabled: true;
      apiKey: string;
      model: string;
      budgetMicroUsd: number;
      spentSeedMicroUsd: number;
      inputPriceMicroUsdPerMillionTokens: number;
      outputPriceMicroUsdPerMillionTokens: number;
      timeoutMs: number;
      maxRetries: number;
      maxOutputTokens: number;
    }
  | { enabled: false; reason: 'disabled' | 'invalid-config'; issues: string[] };

export type AiEnabledConfig = Extract<AiGatewayConfig, { enabled: true }>;

/**
 * One settled (or refused) gateway call, for usage accounting. Contains no
 * prompt, response, account or user identifiers.
 */
export type AiUsageRecord = {
  feature: string;
  model: string | null;
  outcome: 'ok' | AiFallbackReason;
  attempts: number;
  promptTokens: number | null;
  completionTokens: number | null;
  costMicroUsd: number;
  costSource: 'provider' | 'estimate' | 'mixed' | 'none';
  spentMicroUsd: number;
  remainingMicroUsd: number;
  at: string;
};

/**
 * Structured log event. Metadata only; `promptPreview`/`responsePreview`
 * appear solely when the caller opted into previews, and are always passed
 * through {@link redactSensitiveText} first.
 */
export type AiGatewayLogEvent = {
  event: 'ai_gateway';
  feature: string;
  outcome: 'ok' | AiFallbackReason;
  model: string | null;
  attempts: number;
  latencyMs: number;
  promptChars: number;
  responseChars: number | null;
  costMicroUsd: number;
  spentMicroUsd: number;
  remainingMicroUsd: number;
  errorName?: string;
  usageCallbackFailed?: boolean;
  promptPreview?: string;
  responsePreview?: string;
};

export type AiCompletionRequest = {
  /** Stable kebab-case feature id, for accounting. Never a user identifier. */
  feature: string;
  system?: string;
  prompt: string;
  maxOutputTokens?: number;
  temperature?: number;
};

export type AiCompletionResult =
  | { status: 'ok'; text: string; model: string; usage: AiUsageRecord }
  | { status: 'fallback'; reason: AiFallbackReason; usage: AiUsageRecord };

export type AiFetch = (input: string, init: RequestInit) => Promise<Response>;

export type AiGatewayDependencies = {
  /** Injected in tests so no paid call can happen; defaults to global fetch. */
  fetchFn?: AiFetch;
  logger?: (event: AiGatewayLogEvent) => void;
  onUsage?: (record: AiUsageRecord) => void | Promise<void>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Opt-in redacted prompt/response previews in logs. Default off. */
  logContentPreview?: boolean;
};

/** Parses a non-negative decimal USD string into integer micro-USD, or null. */
function parseUsdToMicro(value: string): number | null {
  const match = /^(\d{1,9})(?:\.(\d{1,6}))?$/.exec(value.trim());
  if (!match) return null;
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? '').padEnd(6, '0'));
  const micro = whole * MICRO_USD_PER_USD + fraction;
  return Number.isSafeInteger(micro) ? micro : null;
}

function parseBoundedInt(value: string, min: number, max: number): number | null {
  if (!/^\d{1,9}$/.test(value.trim())) return null;
  const parsed = Number(value.trim());
  return parsed >= min && parsed <= max ? parsed : null;
}

/**
 * Parses AI gateway environment settings, failing closed: anything other
 * than an explicit `AI_GATEWAY_ENABLED=true` with every required setting
 * valid yields a disabled config. When disabled, other variables are not
 * inspected at all, so a stray key or stale model name has no effect.
 * Issue lists contain variable names only, never values.
 */
export function parseAiGatewayConfig(source: Record<string, string | undefined>): AiGatewayConfig {
  const flag = source.AI_GATEWAY_ENABLED?.trim().toLowerCase();
  if (flag === undefined || flag === '' || flag === 'false')
    return { enabled: false, reason: 'disabled', issues: [] };
  if (flag !== 'true')
    return { enabled: false, reason: 'invalid-config', issues: ['AI_GATEWAY_ENABLED'] };

  const issues: string[] = [];

  const apiKey = source.OPENROUTER_API_KEY?.trim() ?? '';
  if (apiKey.length < 16 || apiKey.length > 512 || /\s/.test(apiKey))
    issues.push('OPENROUTER_API_KEY');

  const model = source.AI_MODEL?.trim() ?? '';
  if (!MODEL_PATTERN.test(model) || model.includes('..') || model.includes('//'))
    issues.push('AI_MODEL');

  const budgetMicroUsd =
    source.AI_TOTAL_BUDGET_USD === undefined
      ? AI_GATEWAY_HARD_CAP_MICRO_USD
      : parseUsdToMicro(source.AI_TOTAL_BUDGET_USD);
  if (
    budgetMicroUsd === null ||
    budgetMicroUsd <= 0 ||
    budgetMicroUsd > AI_GATEWAY_HARD_CAP_MICRO_USD
  )
    issues.push('AI_TOTAL_BUDGET_USD');

  const spentSeedMicroUsd =
    source.AI_BUDGET_SPENT_USD === undefined ? 0 : parseUsdToMicro(source.AI_BUDGET_SPENT_USD);
  if (spentSeedMicroUsd === null || (budgetMicroUsd !== null && spentSeedMicroUsd > budgetMicroUsd))
    issues.push('AI_BUDGET_SPENT_USD');

  // Prices are required so the worst case can be reserved before calling.
  // The ceiling ($1000 per million tokens) only rejects obvious unit errors.
  const priceCeilingMicro = 1_000 * MICRO_USD_PER_USD;
  const inputPrice =
    source.AI_INPUT_PRICE_USD_PER_MILLION_TOKENS === undefined
      ? null
      : parseUsdToMicro(source.AI_INPUT_PRICE_USD_PER_MILLION_TOKENS);
  if (inputPrice === null || inputPrice > priceCeilingMicro)
    issues.push('AI_INPUT_PRICE_USD_PER_MILLION_TOKENS');
  const outputPrice =
    source.AI_OUTPUT_PRICE_USD_PER_MILLION_TOKENS === undefined
      ? null
      : parseUsdToMicro(source.AI_OUTPUT_PRICE_USD_PER_MILLION_TOKENS);
  if (outputPrice === null || outputPrice > priceCeilingMicro)
    issues.push('AI_OUTPUT_PRICE_USD_PER_MILLION_TOKENS');
  // Zero prices would defeat pre-call reservation for a paid model. Only a
  // `:free` model may declare them; even then actual reported cost is charged.
  if (
    inputPrice === 0 &&
    outputPrice === 0 &&
    MODEL_PATTERN.test(model) &&
    !model.endsWith(':free')
  ) {
    issues.push('AI_INPUT_PRICE_USD_PER_MILLION_TOKENS');
    issues.push('AI_OUTPUT_PRICE_USD_PER_MILLION_TOKENS');
  }

  const timeoutMs =
    source.AI_REQUEST_TIMEOUT_MS === undefined
      ? DEFAULT_TIMEOUT_MS
      : parseBoundedInt(source.AI_REQUEST_TIMEOUT_MS, 1_000, 60_000);
  if (timeoutMs === null) issues.push('AI_REQUEST_TIMEOUT_MS');
  const maxRetries =
    source.AI_MAX_RETRIES === undefined
      ? DEFAULT_MAX_RETRIES
      : parseBoundedInt(source.AI_MAX_RETRIES, 0, 2);
  if (maxRetries === null) issues.push('AI_MAX_RETRIES');
  const maxOutputTokens =
    source.AI_MAX_OUTPUT_TOKENS === undefined
      ? DEFAULT_MAX_OUTPUT_TOKENS
      : parseBoundedInt(source.AI_MAX_OUTPUT_TOKENS, 16, 1_024);
  if (maxOutputTokens === null) issues.push('AI_MAX_OUTPUT_TOKENS');

  if (
    issues.length > 0 ||
    budgetMicroUsd === null ||
    spentSeedMicroUsd === null ||
    inputPrice === null ||
    outputPrice === null ||
    timeoutMs === null ||
    maxRetries === null ||
    maxOutputTokens === null
  )
    return { enabled: false, reason: 'invalid-config', issues: [...new Set(issues)] };

  return {
    enabled: true,
    apiKey,
    model,
    budgetMicroUsd,
    spentSeedMicroUsd,
    inputPriceMicroUsdPerMillionTokens: inputPrice,
    outputPriceMicroUsdPerMillionTokens: outputPrice,
    timeoutMs,
    maxRetries,
    maxOutputTokens,
  };
}

/**
 * Conservative prompt-token estimate: one token per three UTF-8 bytes plus
 * fixed message overhead. English averages roughly four characters per
 * token, so this overestimates on purpose — reservations must not understate.
 */
export function estimatePromptTokens(text: string): number {
  return Math.ceil(new TextEncoder().encode(text).length / 3) + 16;
}

function tokenCostMicro(tokens: number, priceMicroPerMillionTokens: number): number {
  if (tokens <= 0 || priceMicroPerMillionTokens <= 0) return 0;
  return Math.ceil((tokens * priceMicroPerMillionTokens) / MICRO_USD_PER_USD);
}

/** Worst-case cost of one attempt: estimated prompt tokens + full output allowance. */
export function estimateAiAttemptCostMicroUsd(
  config: Pick<
    AiEnabledConfig,
    'inputPriceMicroUsdPerMillionTokens' | 'outputPriceMicroUsdPerMillionTokens'
  >,
  promptText: string,
  maxOutputTokens: number,
): number {
  return (
    tokenCostMicro(estimatePromptTokens(promptText), config.inputPriceMicroUsdPerMillionTokens) +
    tokenCostMicro(maxOutputTokens, config.outputPriceMicroUsdPerMillionTokens)
  );
}

/**
 * In-process budget ledger in integer micro-USD. Reservations are taken
 * synchronously before any await, so concurrent calls in one process cannot
 * collectively reserve more than the cap. Settling records the honest actual
 * amount even if it exceeds the reservation (wrong price config); spend at
 * or over the cap then blocks every further call, including zero-cost ones.
 */
export class AiBudgetLedger {
  readonly #capMicroUsd: number;
  #spentMicroUsd: number;
  #reservedMicroUsd = 0;
  #nextReservationId = 1;
  readonly #open = new Map<number, number>();

  constructor(capMicroUsd: number, spentMicroUsd = 0) {
    if (
      !Number.isInteger(capMicroUsd) ||
      capMicroUsd <= 0 ||
      capMicroUsd > AI_GATEWAY_HARD_CAP_MICRO_USD
    )
      throw new RangeError('AI budget cap must be a positive micro-USD amount up to US$1');
    if (!Number.isInteger(spentMicroUsd) || spentMicroUsd < 0)
      throw new RangeError('AI spent seed must be a non-negative micro-USD amount');
    this.#capMicroUsd = capMicroUsd;
    this.#spentMicroUsd = spentMicroUsd;
  }

  get capMicroUsd(): number {
    return this.#capMicroUsd;
  }
  get spentMicroUsd(): number {
    return this.#spentMicroUsd;
  }
  get reservedMicroUsd(): number {
    return this.#reservedMicroUsd;
  }
  get remainingMicroUsd(): number {
    return Math.max(0, this.#capMicroUsd - this.#spentMicroUsd - this.#reservedMicroUsd);
  }

  /** Reserves `microUsd` if it fits under the cap; returns a reservation id or null. */
  reserve(microUsd: number): number | null {
    if (!Number.isInteger(microUsd) || microUsd < 0) return null;
    if (this.#spentMicroUsd >= this.#capMicroUsd) return null;
    if (this.#spentMicroUsd + this.#reservedMicroUsd + microUsd > this.#capMicroUsd) return null;
    const id = this.#nextReservationId++;
    this.#open.set(id, microUsd);
    this.#reservedMicroUsd += microUsd;
    return id;
  }

  /** Closes a reservation, charging `actualMicroUsd` (0 releases it unspent). */
  settle(reservationId: number, actualMicroUsd: number): void {
    const reserved = this.#open.get(reservationId);
    if (reserved === undefined) return;
    this.#open.delete(reservationId);
    this.#reservedMicroUsd -= reserved;
    if (Number.isInteger(actualMicroUsd) && actualMicroUsd > 0)
      this.#spentMicroUsd += actualMicroUsd;
  }

  snapshot(): { capMicroUsd: number; spentMicroUsd: number; remainingMicroUsd: number } {
    return {
      capMicroUsd: this.#capMicroUsd,
      spentMicroUsd: this.#spentMicroUsd,
      remainingMicroUsd: this.remainingMicroUsd,
    };
  }
}

/**
 * Redacts likely secrets and personal identifiers from text before it is
 * logged: emails, URLs, bearer/API-key-shaped tokens, long digit runs
 * (phone/OTP/account shapes) and long opaque tokens. This is a last line of
 * defence for opt-in previews; the default is to log no content at all.
 */
export function redactSensitiveText(text: string, maxLength = 120): string {
  const redacted = text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\b(?:sk|pk|rk|xai|ghp|gho|github_pat)[-_][A-Za-z0-9_-]{8,}\b/g, '[redacted]')
    .replace(/\+?\d[\d\s()-]{6,}\d/g, '[number]')
    .replace(/\b[A-Za-z0-9+/=_-]{32,}\b/g, '[token]')
    .replace(/\s+/g, ' ')
    .trim();
  return redacted.length > maxLength ? redacted.slice(0, maxLength) + '…' : redacted;
}

type ProviderReply =
  | {
      kind: 'ok';
      text: string;
      promptTokens: number | null;
      completionTokens: number | null;
      costMicroUsd: number | null;
    }
  | {
      kind: 'retryable';
      reason: 'unavailable' | 'timeout';
      possiblyBilled: boolean;
      retryAfterMs: number | null;
      errorName?: string;
    }
  | { kind: 'final'; reason: AiFallbackReason; possiblyBilled: boolean; errorName?: string };

function safeErrorName(error: unknown): string {
  const name = error instanceof Error ? error.name : typeof error;
  return /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(name) ? name : 'Error';
}

function nonNegativeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * The gateway. `complete` never throws for configuration, budget, provider
 * or network problems: it returns a fallback reason and the caller produces
 * its deterministic result instead.
 */
export class AiGateway {
  readonly #config: AiGatewayConfig;
  readonly #ledger: AiBudgetLedger | null;
  readonly #deps: AiGatewayDependencies;

  constructor(config: AiGatewayConfig, deps: AiGatewayDependencies = {}) {
    this.#config = config;
    this.#deps = deps;
    this.#ledger = config.enabled
      ? new AiBudgetLedger(config.budgetMicroUsd, config.spentSeedMicroUsd)
      : null;
  }

  /** Operator-facing status. Contains no secret values. */
  status(): {
    enabled: boolean;
    reason: 'disabled' | 'invalid-config' | null;
    issues: string[];
    model: string | null;
    budget: { capMicroUsd: number; spentMicroUsd: number; remainingMicroUsd: number } | null;
  } {
    if (!this.#config.enabled)
      return {
        enabled: false,
        reason: this.#config.reason,
        issues: [...this.#config.issues],
        model: null,
        budget: null,
      };
    return {
      enabled: true,
      reason: null,
      issues: [],
      model: this.#config.model,
      budget: this.#ledger?.snapshot() ?? null,
    };
  }

  async complete(request: AiCompletionRequest): Promise<AiCompletionResult> {
    const startedAt = this.#now();
    const feature = typeof request?.feature === 'string' ? request.feature : '';
    const prompt = typeof request?.prompt === 'string' ? request.prompt : '';
    const system = typeof request?.system === 'string' ? request.system : '';
    const promptChars = prompt.length + system.length;

    const finish = (
      outcome: 'ok' | AiFallbackReason,
      fields: {
        attempts: number;
        costMicroUsd: number;
        costSource: AiUsageRecord['costSource'];
        promptTokens?: number | null;
        completionTokens?: number | null;
        responseText?: string;
        errorName?: string;
      },
    ): AiCompletionResult => {
      const usage: AiUsageRecord = {
        feature: FEATURE_PATTERN.test(feature) ? feature : 'invalid',
        model: this.#config.enabled ? this.#config.model : null,
        outcome,
        attempts: fields.attempts,
        promptTokens: fields.promptTokens ?? null,
        completionTokens: fields.completionTokens ?? null,
        costMicroUsd: fields.costMicroUsd,
        costSource: fields.costSource,
        spentMicroUsd: this.#ledger?.spentMicroUsd ?? 0,
        remainingMicroUsd: this.#ledger?.remainingMicroUsd ?? 0,
        at: new Date(this.#now()).toISOString(),
      };
      let usageCallbackFailed = false;
      try {
        const pending = this.#deps.onUsage?.(usage);
        if (pending) pending.catch(() => undefined);
      } catch {
        usageCallbackFailed = true;
      }
      try {
        this.#deps.logger?.({
          event: 'ai_gateway',
          feature: usage.feature,
          outcome,
          model: usage.model,
          attempts: fields.attempts,
          latencyMs: Math.max(0, this.#now() - startedAt),
          promptChars,
          responseChars: fields.responseText === undefined ? null : fields.responseText.length,
          costMicroUsd: fields.costMicroUsd,
          spentMicroUsd: usage.spentMicroUsd,
          remainingMicroUsd: usage.remainingMicroUsd,
          ...(fields.errorName ? { errorName: fields.errorName } : {}),
          ...(usageCallbackFailed ? { usageCallbackFailed: true } : {}),
          ...(this.#deps.logContentPreview
            ? {
                promptPreview: redactSensitiveText(prompt),
                ...(fields.responseText === undefined
                  ? {}
                  : { responsePreview: redactSensitiveText(fields.responseText) }),
              }
            : {}),
        });
      } catch {
        // Logging must never break the feature path.
      }
      return outcome === 'ok'
        ? { status: 'ok', text: fields.responseText ?? '', model: usage.model ?? '', usage }
        : { status: 'fallback', reason: outcome, usage };
    };

    if (!FEATURE_PATTERN.test(feature) || prompt.trim() === '')
      return finish('invalid-request', { attempts: 0, costMicroUsd: 0, costSource: 'none' });
    if (promptChars > MAX_PROMPT_CHARS)
      return finish('input-too-large', { attempts: 0, costMicroUsd: 0, costSource: 'none' });
    if (!this.#config.enabled || !this.#ledger)
      return finish(this.#config.enabled ? 'unavailable' : this.#config.reason, {
        attempts: 0,
        costMicroUsd: 0,
        costSource: 'none',
      });

    const config = this.#config;
    const maxOutputTokens = Math.min(
      config.maxOutputTokens,
      Math.max(1, Math.floor(request.maxOutputTokens ?? config.maxOutputTokens)),
    );
    const temperature =
      typeof request.temperature === 'number' && Number.isFinite(request.temperature)
        ? Math.min(1, Math.max(0, request.temperature))
        : 0;
    const attemptEstimate = estimateAiAttemptCostMicroUsd(
      config,
      system + '\n' + prompt,
      maxOutputTokens,
    );
    // Reserve for every allowed attempt: a timed-out attempt may still bill,
    // and a retry must not be able to push total spend past the cap.
    const reservation = this.#ledger.reserve(attemptEstimate * (config.maxRetries + 1));
    if (reservation === null)
      return finish('budget-exhausted', { attempts: 0, costMicroUsd: 0, costSource: 'none' });

    let attempts = 0;
    let possiblyBilledMicroUsd = 0;
    for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
      attempts += 1;
      const reply = await this.#callProvider(config, system, prompt, maxOutputTokens, temperature);
      if (reply.kind === 'ok') {
        const settled = possiblyBilledMicroUsd + (reply.costMicroUsd ?? attemptEstimate);
        this.#ledger.settle(reservation, settled);
        return finish('ok', {
          attempts,
          costMicroUsd: settled,
          costSource:
            reply.costMicroUsd === null
              ? 'estimate'
              : possiblyBilledMicroUsd > 0
                ? 'mixed'
                : 'provider',
          promptTokens: reply.promptTokens,
          completionTokens: reply.completionTokens,
          responseText: reply.text,
        });
      }
      if (reply.possiblyBilled) possiblyBilledMicroUsd += attemptEstimate;
      if (reply.kind === 'final' || attempt === config.maxRetries) {
        this.#ledger.settle(reservation, possiblyBilledMicroUsd);
        return finish(reply.reason, {
          attempts,
          costMicroUsd: possiblyBilledMicroUsd,
          costSource: possiblyBilledMicroUsd > 0 ? 'estimate' : 'none',
          ...(reply.errorName ? { errorName: reply.errorName } : {}),
        });
      }
      await this.#sleep(this.#backoffMs(attempt, reply.retryAfterMs));
    }
    // Unreachable: the loop always returns on its last attempt.
    this.#ledger.settle(reservation, possiblyBilledMicroUsd);
    return finish('unavailable', {
      attempts,
      costMicroUsd: possiblyBilledMicroUsd,
      costSource: possiblyBilledMicroUsd > 0 ? 'estimate' : 'none',
    });
  }

  async #callProvider(
    config: AiEnabledConfig,
    system: string,
    prompt: string,
    maxOutputTokens: number,
    temperature: number,
  ): Promise<ProviderReply> {
    const fetchFn = this.#deps.fetchFn ?? globalThis.fetch;
    if (typeof fetchFn !== 'function')
      return { kind: 'final', reason: 'unavailable', possiblyBilled: false };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);
    try {
      const response = await fetchFn(OPENROUTER_CHAT_COMPLETIONS_URL, {
        method: 'POST',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          authorization: 'Bearer ' + config.apiKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: config.model,
          messages: [
            ...(system.trim() ? [{ role: 'system', content: system }] : []),
            { role: 'user', content: prompt },
          ],
          max_tokens: maxOutputTokens,
          temperature,
          stream: false,
          // Privacy pin: only zero-data-retention endpoints that do not
          // collect data may serve this request. Never relax on failure.
          provider: { zdr: true, data_collection: 'deny' },
          usage: { include: true },
        }),
      });
      if (response.status === 429)
        return {
          kind: 'retryable',
          reason: 'unavailable',
          possiblyBilled: false,
          retryAfterMs: retryAfterMs(response.headers.get('retry-after')),
        };
      if (response.status >= 500)
        return {
          kind: 'retryable',
          reason: 'unavailable',
          possiblyBilled: true,
          retryAfterMs: retryAfterMs(response.headers.get('retry-after')),
        };
      if (response.status === 402)
        return { kind: 'final', reason: 'budget-exhausted', possiblyBilled: false };
      if (response.status !== 200)
        return { kind: 'final', reason: 'provider-error', possiblyBilled: false };

      const bodyText = await response.text();
      if (bodyText.length > MAX_RESPONSE_CHARS)
        return { kind: 'final', reason: 'invalid-response', possiblyBilled: true };
      let body: unknown;
      try {
        body = JSON.parse(bodyText);
      } catch {
        return { kind: 'final', reason: 'invalid-response', possiblyBilled: true };
      }
      const parsed = parseProviderBody(body);
      if (!parsed) return { kind: 'final', reason: 'invalid-response', possiblyBilled: true };
      return { kind: 'ok', ...parsed };
    } catch (error) {
      const timedOut = controller.signal.aborted;
      return {
        kind: 'retryable',
        reason: timedOut ? 'timeout' : 'unavailable',
        // A request that left this process may have been billed even when
        // no response arrived; charge the estimate rather than understate.
        possiblyBilled: true,
        retryAfterMs: null,
        errorName: safeErrorName(error),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  #backoffMs(attempt: number, retryAfter: number | null): number {
    if (retryAfter !== null) return Math.min(retryAfter, MAX_BACKOFF_MS);
    const base = 250 * 2 ** attempt;
    const jitter = Math.floor((this.#deps.random ?? Math.random)() * 100);
    return Math.min(base + jitter, MAX_BACKOFF_MS);
  }

  #now(): number {
    const value = (this.#deps.now ?? Date.now)();
    return Number.isFinite(value) ? value : Date.now();
  }

  async #sleep(ms: number): Promise<void> {
    if (ms <= 0) return;
    if (this.#deps.sleep) return this.#deps.sleep(ms);
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

function retryAfterMs(header: string | null): number | null {
  if (!header || !/^\d{1,6}$/.test(header.trim())) return null;
  return Number(header.trim()) * 1_000;
}

function parseProviderBody(body: unknown): {
  text: string;
  promptTokens: number | null;
  completionTokens: number | null;
  costMicroUsd: number | null;
} | null {
  if (typeof body !== 'object' || body === null) return null;
  const record = body as Record<string, unknown>;
  // OpenRouter can return an error object with HTTP 200 for some failures.
  if (record.error !== undefined && record.error !== null) return null;
  const choices = record.choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const first = choices[0] as Record<string, unknown> | null;
  const message =
    typeof first === 'object' && first !== null
      ? (first.message as Record<string, unknown> | null)
      : null;
  const content = message?.content;
  if (typeof content !== 'string' || content.trim() === '' || content.length > MAX_CONTENT_CHARS)
    return null;
  const usage =
    typeof record.usage === 'object' && record.usage !== null
      ? (record.usage as Record<string, unknown>)
      : {};
  const promptTokens = nonNegativeNumber(usage.prompt_tokens);
  const completionTokens = nonNegativeNumber(usage.completion_tokens);
  const costUsd = nonNegativeNumber(usage.cost);
  return {
    text: content.trim(),
    promptTokens: promptTokens === null ? null : Math.round(promptTokens),
    completionTokens: completionTokens === null ? null : Math.round(completionTokens),
    // Round up: fractional micro-USD must never round spend down.
    costMicroUsd: costUsd === null ? null : Math.ceil(costUsd * MICRO_USD_PER_USD),
  };
}

/**
 * Builds a gateway from environment settings. In a test environment an
 * enabled gateway without an injected fetch is forced disabled, so a test
 * run can never make a paid call by inheriting a real key.
 */
export function createAiGatewayFromEnv(
  source: Record<string, string | undefined> = process.env,
  deps: AiGatewayDependencies = {},
): AiGateway {
  const config = parseAiGatewayConfig(source);
  if (config.enabled && source.NODE_ENV === 'test' && !deps.fetchFn)
    return new AiGateway({ enabled: false, reason: 'invalid-config', issues: ['NODE_ENV'] }, deps);
  return new AiGateway(config, deps);
}
