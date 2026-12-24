# Operations — AI gateway (OpenRouter, disabled by default)

CareerScope's AI features run through one gateway
(`packages/core/src/ai-gateway.ts`). It is **off unless explicitly enabled**,
spends at most **US$1 total**, routes only to zero-data-retention endpoints
that do not collect data, and every feature keeps a deterministic fallback
that produces the result when AI is disabled, unavailable or out of budget.
The first feature path is the resume bullet rewrite suggestion
(`packages/core/src/ai-bullet-rewrite.ts`), wired as
`POST /api/resume-builder/bullet-rewrite` (authenticated, CSRF-checked,
30 requests/minute per candidate). The API process builds one gateway
singleton from the environment at startup (`apps/api/src/main.ts`) and
shares it between that route and the admin AI usage registry, so both see
the same in-process ledger; embedders and tests that inject no gateway get
a disabled one and never read the environment. The route returns the
suggestion, its source and fallback reason, and secret-free quota/cost
status (request cost, configured cap, spent/remaining in micro-USD). The
bullet is not stored or logged, and the candidate applies any suggestion
manually.

## Enabling (owner approval required)

Do not enable in production without explicit owner approval and the
permitted-use/privacy review for the feature. When approved:

1. In OpenRouter, create a dedicated key with a **US$1 total limit** and
   zero-data-retention / no-data-collection account settings. The key limit
   is the provider-side backstop: the in-process ledger cannot see spend
   from other processes or before a restart.
2. Choose a cheap model that has ZDR endpoints (check OpenRouter's ZDR
   endpoint list). Free (`:free`) models usually have no ZDR endpoint, so
   requests fail closed to the deterministic fallback rather than relaxing
   privacy routing.
3. Set the environment values below (names only here; real values live only
   in the host's protected env/secret files, never in git).
4. Restart, confirm the gateway status reports `enabled` with the expected
   model and budget, and watch the first usage records.

## Environment

| Variable                                 | Rule                                                               |
| ---------------------------------------- | ------------------------------------------------------------------ |
| `AI_GATEWAY_ENABLED`                     | Unset/`false` = disabled (default). Only `true` enables.           |
| `OPENROUTER_API_KEY`                     | Required when enabled. Presence alone never enables anything.      |
| `AI_MODEL`                               | Required when enabled.                                             |
| `AI_INPUT_PRICE_USD_PER_MILLION_TOKENS`  | Required when enabled; from the model's OpenRouter pricing.        |
| `AI_OUTPUT_PRICE_USD_PER_MILLION_TOKENS` | Required when enabled. Zero prices only for `:free` models.        |
| `AI_TOTAL_BUDGET_USD`                    | Optional, default `1`. Must be in (0, 1]; above US$1 fails closed. |
| `AI_BUDGET_SPENT_USD`                    | Optional seed of prior spend after a restart, default `0`.         |
| `AI_REQUEST_TIMEOUT_MS`                  | Optional, 1000–60000, default 15000.                               |
| `AI_MAX_RETRIES`                         | Optional, 0–2, default 1. Retries only on 429/5xx/timeout/network. |
| `AI_MAX_OUTPUT_TOKENS`                   | Optional, 16–1024, default 256.                                    |

Any invalid value while `AI_GATEWAY_ENABLED=true` disables the gateway
(fail closed) and reports the offending variable names, never values. In a
test environment (`NODE_ENV=test`) an enabled gateway without an injected
mock fetch is forced disabled, so tests can never make a paid call.

## How the US$1 cap is enforced

1. **Provider key limit** — US$1 total on the OpenRouter key (operator step
   above). This is the hard guarantee across processes and restarts.
2. **Pre-call reservation** — before any request, the worst case
   (conservative prompt-token estimate + full output allowance, multiplied
   by every allowed attempt) is reserved against the in-process ledger.
   If it does not fit under the budget, no request is made and the feature
   uses its deterministic fallback (`budget-exhausted`).
3. **Honest settlement** — the provider-reported `usage.cost` settles the
   reservation. Missing cost, timeouts, network failures and 5xx responses
   settle at the conservative estimate, because those attempts may have
   been billed. Spend at or over the cap blocks all further calls.

Accounting is in integer micro-USD. Each call emits a usage record
(feature, model, outcome, attempts, token counts, cost, spent/remaining)
through the gateway's `onUsage` callback, which the API process wires to
the durable `ai_usage_ledger` for settled attempts (see below). Seed
`AI_BUDGET_SPENT_USD` after a restart if in-process spend continuity
matters before the first new attempt.

## Privacy and logging

- Every request sends `provider: { zdr: true, data_collection: 'deny' }`.
  If no compliant endpoint can serve the model, the call fails and the
  deterministic fallback runs; routing is never relaxed.
- Logs and usage records contain metadata only — no prompt or response
  text, no user identifiers, no key material, no provider error messages.
  Optional content previews (`logContentPreview`) are off by default and
  pass through redaction (emails, URLs, bearer/key-shaped tokens, long
  digit runs) when enabled.
- Feature-level validation (`packages/core/src/ai-evaluation.ts`) rejects
  AI output that invents numbers, dates, contact details, links, named
  entities/technologies or unsupported claims, falling back to the
  deterministic wording. A 20-case hand-labelled synthetic golden set
  pins rejection recall and acceptance precision; it contains no
  candidate or provider data and does not evaluate live model output.

## Known gaps

- Per-user fairness is the daily quota below plus per-candidate rate
  limiting; the in-process ledger and provider-side US$1 key limit
  still bound total spend across processes.
- The evaluation golden set is synthetic; live model output quality is
  unmeasured while the gateway stays disabled. Enable only behind the
  deterministic fallback and fact-preservation checks, with candidate
  review of every suggestion.
- Prices are operator-configured; if they understate the model's real
  price, settlement records the honest higher cost and blocks further
  calls at the cap, but a single call could exceed its reservation. Keep
  prices current with the model's OpenRouter pricing page.

## Durable usage ledger (Batch 92)

Settled attempts append metadata-only rows to `ai_usage_ledger`
(migration 0030) through the gateway `onUsage` callback in the API
process: feature, model, outcome, attempts, token counts and integer
micro-USD cost, with spent/remaining after the attempt. Prompt and
response text and account identifiers are never stored. Refused
zero-attempt calls are not persisted. The admin AI usage registry
reports durable entries and total cost across processes and restarts.
The gateway remains disabled by default; billing is not configured and
the provider-side US$1 key limit remains the backstop.

## Per-user daily quota (Batch 100)

One account may spend at most 50,000 micro-USD (US$0.05) of the shared
US$1 hard cap per UTC day. The owner-scoped `ai_user_usage` counter
(migration 0033) stores the day, settled cost and attempt count only —
never prompt or response text — and cascade-deletes with the account;
it is disclosed in the privacy notice draft. The bullet-rewrite route
reserves the request's worst-case cost against the counter in one
atomic conditional upsert before any provider call, then settles the
reservation to the actual cost by delta, so concurrent requests cannot
collectively overspend the quota; a reservation orphaned by a crash
stays counted for the day (fail-closed). Reservation runs only when the
gateway is enabled, so a disabled gateway reads and writes nothing. An
account whose quota cannot cover the reservation receives the
deterministic suggestion with `budget-exhausted` and no provider call;
malformed recorded spend fails closed, and the response reports
`ai.quota.userDaily` (cap/spent/remaining, scope `per-user-daily`).
The gateway remains disabled by default and no paid activation is
implied.

## Settlement reconciliation and alerts

Three records must agree once nothing is in flight: the in-process
ledger, the durable `ai_usage_ledger` (append-only settled attempts) and
the global `ai_budget_counter` (reservations settled by delta, seeded
from the ledger by migration 0040). `GET /api/admin/ai-usage` reports
`settlementReconciliation` — ledger entries/total, counter spend,
`driftMicroUsd` (counter − ledger) and operator alerts. It is
report-only: reconciliation never rewrites either total, because silently
"fixing" spend would hide the failure it exists to detect.

| Drift                                            | Meaning                                                                                | Alert                                                                                           |
| ------------------------------------------------ | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `0`                                              | Reconciled                                                                             | none                                                                                            |
| counter ahead, counter updated within 15 minutes | Reservation likely in flight                                                           | `counter-ahead-in-flight` (warning); recheck after it settles                                   |
| counter ahead, no recent counter update          | Orphaned reservation (crash) or failed ledger append; drift stays counted, fail-closed | `counter-ahead-stale` (critical)                                                                |
| ledger ahead of counter                          | A settlement reached the ledger without the counter; the cap may be overspent          | `ledger-ahead-of-counter` (critical) — do not enable further AI calls until reconciled manually |
| counter row missing/malformed                    | Spend cannot be proven below the cap                                                   | `counter-missing` (critical), status `unknown`                                                  |
| counter at US$1                                  | Hard cap reached, further calls blocked                                                | `cap-reached` (warning)                                                                         |

A settled attempt whose durable-ledger append fails (or is refused)
alerts immediately, not only at reconciliation time: the gateway emits
its metadata-only log event with `usageCallbackFailed: true`, and the API
process logs it at warning level (`AI settlement ledger append failed;
reconcile AI spend`). No prompt, response, account identifier or key
material is logged. There is no external alerting channel wired up yet —
alerts are the admin registry above plus these process logs; do not
claim paging/email alerting until one is actually configured and tested.
