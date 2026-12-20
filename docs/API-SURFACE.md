# API Surface (CareerScope)

HTTP endpoints registered by the current API source. Derived by reading
[apps/api/src/app.ts](../apps/api/src/app.ts), which registers all of them
in one file. Source changes require deployment before they affect a hosted API.

## Interactive OpenAPI Documentation

The CareerScope source includes authenticated Swagger UI at `/api/docs/`, with the
OpenAPI 3.0.3 specification at `/api/docs/json` and `/api/docs/yaml`. This is
available only after running the updated API; adding it to source does not
deploy it. Sign in through the application first, then open `/api/docs/` on
that same origin. Expand an operation, select **Try it out**, supply its input,
and select **Execute**. These are real operations, not a sandbox: use synthetic
data for verification. Logout and password changes invalidate the current session.

The browser uses the existing HttpOnly cookie and fetches a fresh CSRF token
from `/api/session` before each authenticated mutation. Do not paste cookies or
tokens into Swagger's authorization controls. The browser supplies `Origin`;
the API still enforces its exact match. Idempotent operations require an
`Idempotency-Key`: reuse one only to retry the same input. Resume uploads use
raw `application/octet-stream`, not multipart form data. SSE output is buffered
by Try It Out until the connection closes, rather than displayed as live events.

The UI, redirects, JSON/YAML and local assets all require a valid session and
return `Cache-Control: no-store`. External validation, query-string UI
configuration and persistent authorization are disabled. Requests are limited to
same-origin `/api/` URLs. The docs-only CSP allows local scripts/styles and
inline style attributes; ordinary API security headers are unchanged.

Schemas are added only by Swagger's documentation transform, not to Fastify's
runtime validators or serializers. The regression in
[database.integration.test.ts](../tests/integration/database.integration.test.ts) compares the spec
to actual route registrations, including disabled resume capabilities. All
resume routes remain registered when storage is disabled: listing reports
`enabled: false`, while storage operations return 503. Cancellation depends on
the injected `cancelUpload` capability, which the current `main.ts` adapter
does not supply. The spec reports those configured capabilities and registration
availability rather than hiding their routes.

Dependencies are pinned to `@fastify/swagger` 9.8.1 and `@fastify/swagger-ui`
6.1.1. The latter's published plugin metadata supports Fastify 5 and resolves
a patched static server; older UI 5.x releases pull an affected static dependency.

Contract changes are checked with the consumer breaking-diff gate
(`scripts/ci/check-openapi-breaking.mjs`, `npm run contract:check -- --base
<openapi.json> --head <openapi.json>`): a pure comparison of two OpenAPI JSON
documents that fails on removed paths/operations/response statuses or
properties, added required request properties, type/format changes, removed
enum values and newly required parameters, while additive changes pass and
invalid input fails closed. It compares explicitly supplied files only and
is not yet wired into the CI workflow against a stored baseline; see
[TESTING](TESTING.md).

---

## Global request contract

Applied by a single `onRequest` hook, in this order:

1. `Cache-Control: no-store` on every response.
2. `/api/health` short-circuits here. The auth hook (private-test-access gate, Origin,
   session, CSRF) does not apply to it, but the route is rate-limited per client
   address (60 per 60 seconds) and answers `429` beyond that.
3. **Origin check.** Any method other than `GET`, `HEAD` or `OPTIONS` must carry
   `Origin` exactly equal to the configured app origin, or the request is
   rejected `403 Origin denied`. A missing `Origin` fails this check.
4. `/api/login`, `/api/otp/request`, `/api/otp/verify` and
   refresh short-circuit here — unauthenticated mutations still require Origin,
   and step 3 has already run.
5. **Session.** The opaque token in the `careerscope_CareerScope_session` cookie is looked up.
   `/api/session` returns whatever it found, including "nothing".
6. Everything else requires a session, or `401 Authentication required`.
7. **CSRF.** Any non-`GET`/`HEAD`/`OPTIONS` request must carry `x-csrf-token`
   matching the session's token, or `403 CSRF check failed`.

Authenticated mutations require both a valid `Origin` and a valid CSRF token;
login and OTP request/verification require Origin but not CSRF. `ownerId` is taken from the
session, never from the request body or path.

### Server limits

| Setting             | Value                                                          |
| ------------------- | -------------------------------------------------------------- |
| `bodyLimit`         | 16 KiB (resume upload routes raise this to the resume maximum) |
| `requestTimeout`    | 15 s                                                           |
| `connectionTimeout` | 10 s                                                           |
| `trustProxy`        | `false` — forwarded headers are never believed                 |

### Error envelope

Every failure, from every route and from the framework itself, has one body shape
(`apps/api/src/errors.ts`, declared as `ErrorEnvelope` in the OpenAPI document):

```json
{ "code": "RATE_LIMITED", "message": "Too many requests", "requestId": "<uuid>", "details": {} }
```

| Field       | Meaning                                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `code`      | Stable machine code. Clients branch on this, never on `message`.                                                                                        |
| `message`   | Client-safe text. Never contains internal detail, submitted values or personal data.                                                                    |
| `requestId` | Correlates the response with the server log. Always present.                                                                                            |
| `details`   | Optional. Only a validation failure sets it: `{ "issues": [{ "path": "field.name", "code": "<zod issue code>" }] }`. Submitted values are never echoed. |

Default code per status:

| Condition                                                           | Status | `code`                                                                                               | `message`                                                                              |
| ------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `ZodError`, `InvalidResumeUpload`, malformed JSON                   | 400    | `INVALID_REQUEST`                                                                                    | `Invalid request` (route text for some)                                                |
| missing or expired session, bad one-time code                       | 401    | `AUTHENTICATION_REQUIRED`                                                                            | route text                                                                             |
| origin or CSRF check, private test access                           | 403    | `FORBIDDEN`                                                                                          | route text                                                                             |
| unknown route (signed in), unavailable feature, record not owned    | 404    | `NOT_FOUND`                                                                                          | route text                                                                             |
| method not allowed                                                  | 405    | `METHOD_NOT_ALLOWED`                                                                                 | `Method not allowed`                                                                   |
| request timeout                                                     | 408    | `REQUEST_TIMEOUT`                                                                                    | `Request timeout`                                                                      |
| `ProfileRevisionConflict`, `LeadRevisionConflict`, other `Conflict` | 409    | the `Conflict.code` (for example `PROFILE_REVISION_CONFLICT`); `CONFLICT` for a plain state conflict | mapped text, else `The request conflicts with the current state; reload and try again` |
| payload too large                                                   | 413    | `PAYLOAD_TOO_LARGE`                                                                                  | `Request too large`                                                                    |
| unsupported content type                                            | 415    | `UNSUPPORTED_MEDIA_TYPE`                                                                             | `Unsupported media type`                                                               |
| rate limit exceeded                                                 | 429    | `RATE_LIMITED`                                                                                       | route text                                                                             |
| dependency (Redis, database, provider) unavailable                  | 503    | `SERVICE_UNAVAILABLE`                                                                                | route text                                                                             |
| `ResumeStorageLimit`                                                | 507    | `STORAGE_LIMIT_REACHED`                                                                              | `Resume storage capacity reached`                                                      |
| anything unhandled                                                  | 500    | `INTERNAL_ERROR`                                                                                     | `Internal error`                                                                       |

The 409 codes the web client maps (`apps/web/src/lib/api.ts`) are unchanged. The wire change
from the earlier `{ error, code?, requestId }` shape is that the text moved from `error` to `message` and
`code` is now present on every error. The web client reads only `code`, so it needed no change.

`DELETE /api/account/sessions/:id` answers 404 for an id that is not one of the caller's sessions. The
revocation is scoped to the caller's own sessions, so an unknown id and another user's id are
indistinguishable and no existence is revealed.

An unknown route answers `401 AUTHENTICATION_REQUIRED` to an anonymous caller, because the authentication
hook (step 6 above) runs before routing falls through to the not-found handler, and `404 NOT_FOUND` to a
signed-in caller. Anonymous callers therefore cannot probe which paths exist.

Coverage for each status: `apps/api/src/error-handler.test.ts` covers 400, 401, 403, 404, 405, 408, 413, 415,
429, 500 and 503. The 405 and 408 cases throw framework-shaped errors from throwaway routes (Fastify
sets `statusCode` on them) because a real 408 needs a stalled socket. 409 and 507 need real database
state and are covered by integration tests: 409 in `apps/api/src/resumes.integration.test.ts`,
`apps/api/src/interviews.integration.test.ts` and `tests/integration/database.integration.test.ts`;
507 in `apps/api/src/resumes.integration.test.ts` and `tests/integration/database.integration.test.ts`.

Route-family coverage: the same file sends an authenticated call with an invalid body to every route in the
OpenAPI document and checks that each failure is an envelope that echoes none of the submitted values. It
also fails when a registered route has no row in the tables below.

### Breaking changes

Recorded from commit `e4dad89` and the working tree after it. Clients written against the earlier API must change:

| Change                                                           | Before                                      | Now                                                                                                                      |
| ---------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Error body shape                                                 | `{ error, code?, requestId }`               | `{ code, message, requestId, details? }`; the text moved from `error` to `message` and `code` is always present          |
| Unknown routes                                                   | Fastify's default not-found body            | The envelope with `NOT_FOUND` (`401` for anonymous callers, see above)                                                   |
| `POST /api/register`                                             | Answered `404 Registration unavailable`     | Removed: anonymous callers get `401`, signed-in callers `404`. Accounts are created only by the email one-time-code flow |
| `DELETE /api/account/sessions/:id` with an unknown or foreign id | `204` for any id, whether or not it existed | `404 Session not found`; the web client treats it as "already gone" and refreshes the list                               |
| Unhandled-error text                                             | 500 said `Service unavailable`              | 500 says `Internal error` (changed after `e4dad89`; `apps/api/src/errors.ts`)                                            |

The 409 conflict codes and the `Conflict.code` to message mapping are unchanged.

Owner roadmap item 1.09 review: focused API and browser-client unit tests cover the shared response
envelope, safe status messages, conflict-code mapping, malformed responses, and unread response-body
cancellation. PostgreSQL integration tests exercise the database-backed 409 and 507 cases. The
owner-roadmap verification results and local Node-version limitation are recorded in
[TEST-MATRIX](TEST-MATRIX.md); hosted Node 24 CI on the item PR remains authoritative.

`apps/api/src/error-handler.test.ts` checks the envelope for every status above, probes every documented
route unauthenticated and cross-origin, and checks the OpenAPI document declares the envelope for every
4xx and 5xx response. Internal error detail is never returned; 500s are logged against `requestId`.

---

## Endpoints

`Auth` = requires a session. `CSRF` = requires `x-csrf-token` and `Origin`.

### Health and session

| Method | Path                                  | Auth | CSRF        | Notes                                                                                                                                                                                |
| ------ | ------------------------------------- | ---- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/api/health`                         | no   | no          | Exempt from the auth hook, but rate-limited (429). Returns status only. Exempt from maintenance mode.                                                                                |
| GET    | `/api/session`                        | no   | no          | Returns the current session or absence of one. Limited to 120 reads per minute per client address; users behind one shared address share that budget and get 429 `Too many requests` |
| POST   | `/api/login`                          | no   | Origin only | Test-access account selection only                                                                                                                                                   |
| POST   | `/api/otp/request`                    | no   | Origin only | Sign-in or explicitly configured signup challenge                                                                                                                                    |
| POST   | `/api/otp/verify`                     | no   | Origin only | Verifies a challenge and establishes an opaque session                                                                                                                               |
| POST   | `/api/session/logout`                 | no   | Origin only | Signs out with the refresh cookie after the access cookie has expired; revokes the session family. The web client uses this route                                                    |
| GET    | `/api/account/legal`                  | yes  | no          | Terms and privacy acceptance status. Reads are never blocked by a pending acceptance                                                                                                 |
| POST   | `/api/account/legal/accept`           | yes  | yes         | Accepts the current terms and privacy versions. An out-of-date version is refused with 409. While an acceptance is pending, every other change returns 403                           |
| GET    | `/api/account/recovery-email`         | yes  | no          | Recovery status: configured flag and dates only. The address is never returned                                                                                                       |
| POST   | `/api/account/recovery-email/request` | yes  | yes         | Sends a confirmation code to a candidate recovery address. Same reply whether or not a code was sent                                                                                 |
| POST   | `/api/account/recovery-email/verify`  | yes  | yes         | Confirms the recovery address with its code. Recovery sign-in is available 72 hours later                                                                                            |
| POST   | `/api/account/totp/setup`             | yes  | yes         | Starts authenticator setup for admin sign-in. Returns the secret once. Refused once an authenticator is confirmed                                                                    |
| POST   | `/api/account/totp/confirm`           | yes  | yes         | Confirms the authenticator with a code from the app. Required before an account can be made an admin                                                                                 |
| DELETE | `/api/account/recovery-email`         | yes  | yes         | Removes the recovery address and sends a notice to the sign-in address                                                                                                               |
| POST   | `/api/recovery/request`               | no   | Origin only | Anonymous. Sends a recovery sign-in code to the confirmed recovery address after its cooldown. Same reply whether or not the account exists                                          |
| POST   | `/api/recovery/verify`                | no   | Origin only | Anonymous. Verifies a recovery sign-in code and establishes a session. Every rejected attempt returns the same 401                                                                   |
| POST   | `/api/logout`                         | yes  | yes         |                                                                                                                                                                                      |
| POST   | `/api/session/refresh`                | no   | Origin only | Rotates the HttpOnly refresh cookie and returns `{ authenticated: true, csrf }`; reuse of a consumed token revokes the session family                                                |

### Account

| Method | Path                                  | Auth | CSRF | Success                                                                      |
| ------ | ------------------------------------- | ---- | ---- | ---------------------------------------------------------------------------- |
| GET    | `/api/account/sessions`               | yes  | no   | `200 { sessions: [{ id, createdAt, lastUsedAt, deviceLabel, current }] }`    |
| DELETE | `/api/account/sessions/:id`           | yes  | yes  | `204`; `404` for an unknown or foreign id                                    |
| POST   | `/api/account/sessions/revoke-others` | yes  | yes  | `204`                                                                        |
| POST   | `/api/account/email-change/request`   | yes  | yes  | `202 { message, expiresInSeconds }`; `404` when email sign-in is not enabled |
| POST   | `/api/account/email-change/verify`    | yes  | yes  | `200 { verified: "current" or "new", emailChanged }`                         |
| GET    | `/api/account/marketing-consent`      | yes  | no   | `200 { optedIn, version }`                                                   |
| POST   | `/api/account/marketing-consent`      | yes  | yes  | `200 { optedIn }`                                                            |

The executable test-access API returns 404 for registration and password changes,
regardless of REGISTRATION_ENABLED. The isolated legacy regression harness retains
password contracts; it is not a public signup integration. Hosted selection also
requires the staging password and private proxy assertion.

### Profile

| Method | Path                                    | Auth | CSRF |
| ------ | --------------------------------------- | ---- | ---- |
| GET    | `/api/profile`                          | yes  | no   |
| PUT    | `/api/profile`                          | yes  | yes  |
| GET    | `/api/profile/photo`                    | yes  | no   |
| PUT    | `/api/profile/photo`                    | yes  | yes  |
| DELETE | `/api/profile/photo`                    | yes  | yes  |
| GET    | `/api/preparation`                      | yes  | no   |
| GET    | `/api/preparation/system-design`        | yes  | no   |
| POST   | `/api/preparation/system-design/review` | yes  | yes  |
| GET    | `/api/preparation/technical`            | yes  | no   |
| POST   | `/api/preparation/technical/review`     | yes  | yes  |
| GET    | `/api/preparation/behavioral`           | yes  | no   |
| POST   | `/api/preparation/behavioral/review`    | yes  | yes  |
| POST   | `/api/application-answers/draft`        | yes  | yes  |
| GET    | `/api/profile/accessibility`            | yes  | no   |
| PUT    | `/api/profile/scheduled-discovery`      | yes  | yes  |
| GET    | `/api/profile/verification-claims`      | yes  | no   |
| POST   | `/api/profile/verification-claims`      | yes  | yes  |
| PUT    | `/api/profile/verification-claims/:id`  | yes  | yes  |
| DELETE | `/api/profile/verification-claims/:id`  | yes  | yes  |
| GET    | `/api/profile/visibility`               | yes  | no   |
| PUT    | `/api/profile/visibility`               | yes  | yes  |

`GET /api/profile/accessibility` returns `{ reducedMotion }`. `PUT /api/profile/scheduled-discovery`
takes `{ enabled }` and returns `{ scheduledDiscoveryEnabled }`.
`GET /api/profile/photo` returns `204 No Content` when no private profile picture is saved.

`PUT /api/profile` carries a revision. A stale revision is a 409, not a
last-write-wins overwrite.

When a candidate applies corrections from a parsed resume, the revisioned
profile stores `resumeId` and the `resumeImportFields` they explicitly accepted.
For a newly selected source, the API checks that the upload belongs to the
authenticated owner and has a parsed result. This records import provenance;
it does not automatically synchronize later resume changes into the profile.
For an explicit resume-to-profile sync, the candidate selects a parsed resume
version and individual values to apply, then saves through this same revisioned
profile endpoint. A stale revision returns the standard conflict response; no
automatic merge is attempted.

The candidate profile may include the explicitly selected career segment
`student`, `fresher`, or `experienced`. It is optional for legacy profiles and
is not inferred from age or experience; it does not independently establish
education, identity, eligibility or verification.

Candidates may also save private, self-reported education entries, a graduation
year (1900–2100), work-history summaries, and project summaries. Each list
accepts up to 20 non-empty entries of at most 200 characters. These claims are
owner-scoped profile data; they are neither independently verified nor inputs
to deterministic matching.
Historical profile rows may omit these keys: profile reads preserve the stored
shape, while the profile editor displays absent lists/year as blank. The first
successful save writes the normalized empty lists if left blank. No data
backfill is performed.

Verification claims (item 3.14) are candidate-declared metadata only: type,
issuer, reference or HTTPS link, and date, at most 20 per profile. The server
sets status to `claimed-unverified`; a client cannot supply a status, and no
surface may present a claim as verified. No identity check, KYC, issuer lookup
or document review happens. Claims are owner-only: editing or deleting an id
that is not the caller's claim returns 404, and there is no public or
recruiter read path. Adding a claim requires a saved profile (409
`PROFILE_NOT_SAVED`); exceeding the bound returns 409 `CLAIM_LIMIT_REACHED`.

Profile visibility (item 3.15) is private-only. `GET /api/profile/visibility`
always returns `{ visibility: "private" }`, and `PUT` accepts only that value;
public or recruiter values are rejected with 400 before storage is touched.
The profile editor shows those options disabled with honest copy. Enabling
any wider visibility requires an owner-approved consent model and the B-03
legal gate. See
[VERIFICATION-AND-VISIBILITY-DECISION.md](requirements/VERIFICATION-AND-VISIBILITY-DECISION.md).

Preparation is deterministic. External AI elaboration has been removed.

### Resumes

| Method | Path                           | Auth | CSRF | Rate limit  |
| ------ | ------------------------------ | ---- | ---- | ----------- |
| GET    | `/api/resumes`                 | yes  | no   | —           |
| POST   | `/api/resumes`                 | yes  | yes  | 5 / hour    |
| GET    | `/api/resumes/:id`             | yes  | no   | —           |
| GET    | `/api/resumes/:id/file`        | yes  | no   | 30 / minute |
| POST   | `/api/resumes/:id/recover`     | yes  | yes  | 10 / hour   |
| POST   | `/api/resumes/:id/cancel`      | yes  | yes  | 20 / minute |
| DELETE | `/api/resumes/:id`             | yes  | yes  | 20 / minute |
| PUT    | `/api/resumes/:id/corrections` | yes  | yes  | 30 / minute |

`POST /api/resumes` takes `application/octet-stream`, requires an
`Idempotency-Key` header, and returns `202` with the upload id and status. An
optional `X-Resume-Target-Role` stores a candidate-chosen label (up to 80
characters). `X-Resume-Version-Group` starts a new version in an existing
owner-scoped series and requires the same label, no active upload, and at least
one successfully parsed version. A rejected, cancelled, or deleted later
version does not block continuation from the latest parsed version; a
persistent series counter ensures the next number is never reused. The server
allocates that number transactionally. It
returns `507` when storage capacity is exhausted, and `409` if the upload record
changed underneath it. A reused idempotency key with different content returns
`409` with code `IDEMPOTENCY_KEY_REUSED`. Client disconnect aborts the in-flight
write and leaves the upload `uploading`, where `recover` or a retry with the same
key can finish it.

`GET /api/resumes` returns up to 50 items. Each has `targetRole` (nullable),
`versionGroupId`, `versionNumber`, `status` (`uploading`,
`queued`, `cancelling`, `cancelled`, `parsed` or `rejected`) and `cancellable`,
which is true only when the server has the storage cancel capability and the
status is `uploading` or `cancelling`. The response also carries
`cancellationEnabled`. The web panel shows the cancel control only when
`cancellable` is true.

`GET /api/resumes/:id/file` downloads the original PDF or DOCX for a settled,
successfully parsed upload belonging to the signed-in owner. The response carries
the validated media type and a fixed filename (`resume.pdf` or `resume.docx`)
as a private, no-store attachment. Unknown, foreign, pending and rejected
records return `404` without accessing file storage. Eligibility checks only the
owner-scoped settlement status; no extracted résumé text or derived profile
fields are loaded. This is a download endpoint, not an in-app rendering or
extracted-text preview.

`POST /api/resumes/:id/cancel` is synchronous and owner-scoped. It moves an
`uploading` upload to `cancelling`, writes the storage cancellation marker, then
sets `cancelled` and returns `200` with `{ id, status }`. Repeating it returns
`cancelled` again, and calling it on a `cancelling` upload finishes the cleanup.
No worker is involved. An unknown id or another owner's id returns `404`. A
`queued`, `parsed` or `rejected` upload returns `409` with code
`UPLOAD_NOT_CANCELLABLE`. If the owner's cancellation marker quota or the storage
volume is full it returns `507`. Once the store-wide marker limit is reached, an
owner with no marker yet can still cancel from a reserve of one tenth of that
limit, so other owners cannot starve a first cancellation.

`cancel` and `delete` return `503` when the storage backend does not provide the
corresponding capability, rather than silently doing nothing. The API process
supplies both when private resume storage is configured.

### Leads

| Method | Path                                 | Auth | CSRF |
| ------ | ------------------------------------ | ---- | ---- |
| GET    | `/api/leads`                         | yes  | no   |
| POST   | `/api/leads`                         | yes  | yes  |
| POST   | `/api/leads/bulk-archive`            | yes  | yes  | `200 { archived: string[], skipped: string[] }`   |
| GET    | `/api/leads/by-job/:jobId`           | yes  | no   |
| GET    | `/api/leads/:id`                     | yes  | no   |
| GET    | `/api/leads/:id/history`             | yes  | no   |
| GET    | `/api/leads/:id/possible-duplicates` | yes  | no   | `200 { entries: PossibleDuplicateApplication[] }` |
| PUT    | `/api/leads/:id`                     | yes  | yes  |
| POST   | `/api/leads/:id/acknowledgement`     | yes  | yes  | `200 Lead` with latest `employerAcknowledgement`  |
| GET    | `/api/leads/:id/interview-questions` | yes  | no   |

Leads are revisioned like profiles; `PUT` with a stale revision is a 409.
`lead_history` records every revision.

`GET /api/leads` accepts an optional `q` (trimmed, max 120 chars, 9.02):
a case-insensitive substring over the owner's notes, the posting
title/company and tags, inside the selected status; LIKE wildcards in `q`
are literal and an empty `q` is no filter. `POST /api/leads/bulk-archive`
(9.02) takes `{ ids }` with 1–50 unique lead ids and archives only the
caller's `saved` leads (revision+1, `status_changed_at` moved, one history
row each); leads in an application status, already archived, or not the
caller's are reported in `skipped`, never confirmed. Both lists keep the
request order.

Profile/preference edits trigger match recomputation (7.12): a
revision-guarded profile save that changes the matching-relevant profile
(titles, skills, locations, salary, experience — not name/contact) enqueues
a durable `search.recompute` in the same transaction when recomputable
searches exist. The worker rescores against the current profile plus the
latest derived resume; a result computed against a superseded profile
revision is refused, so the newer save's recompute wins. Refresh is
asynchronous, not part of the save response.

Updates may carry nullable candidate-reported `applicationEvidence`: method,
appliedAt (valid non-future ISO timestamp), confirmation, source and confidence.
Entering an application lifecycle stage requires a report; existing legacy rows
remain readable. Archive/restore preserves evidence, and history exposes the
previous status and whether notes/evidence changed. Evidence is the candidate's
claim, not an ATS event. Opening the application URL never mutates the status.

`POST /api/leads/:id/acknowledgement` (9.09) records an employer
acknowledgement the candidate received: `receivedAt` (non-future ISO
timestamp), `source` (1–160 chars, candidate's label for where it came from)
and nullable `reference` (≤240 chars). It is the candidate's report only —
CareerScope does not ingest employer/ATS acknowledgements or verify the claim
with the employer — and it stays separate from candidate-reported application
evidence. Only application-status leads (applied, interviewing, offer,
rejected, withdrawn) can carry one; a saved or archived lead is
`409 ACKNOWLEDGEMENT_REQUIRES_APPLICATION`, a foreign lead is 404.
Acknowledgements are append-only; reads expose the newest. Recording one
never changes status, revision or application evidence.

`GET /api/leads/:id/interview-questions` (11.06) returns deterministic,
rules-based practice questions generated from the caller's own saved posting
only — its title, company and the recorded matched/missing skills
(required gaps before preferred) — labelled `generatedFrom: saved-posting`
with the saved field each question is based on. No model call is made, no
employer facts beyond the saved snapshot are claimed, and these are not the
employer's actual interview questions. A saved posting without a match
breakdown gets title/company questions only, with that limit stated. A
foreign lead is 404; nothing is stored.

### Interviews, notifications, feedback and sources

| Method | Path                           | Auth | CSRF | Success                                                                                                 |
| ------ | ------------------------------ | ---- | ---- | ------------------------------------------------------------------------------------------------------- |
| GET    | `/api/leads/:id/interviews`    | yes  | no   | `200 { items: InterviewRound[] }`                                                                       |
| POST   | `/api/leads/:id/interviews`    | yes  | yes  | `200 InterviewRound`                                                                                    |
| PUT    | `/api/interviews/:id`          | yes  | yes  | `200 InterviewRound`; a stale `revision` is a 409                                                       |
| GET    | `/api/interviews/calendar.ics` | yes  | no   | `200 text/calendar` download of own rounds (contacts/notes excluded); no invites sent, no calendar sync |

Interview rounds carry structured feedback (11.12) recorded by the candidate
only — `feedbackOutcome` (`pending`/`advanced`/`rejected`/`offer`/
`no_decision`), `feedbackOutcomeReason` (≤1000), `feedbackStrengths` and
`feedbackImprovements` (≤2000 each), `feedbackFollowUpAction` (≤500) and
`feedbackFollowUpAt` (a date requires an action). The fields are optional on
create/update: omitted on create means pending/empty defaults, omitted on
update preserves the stored feedback, so older clients keep working. Feedback
is never an employer-claimed decision, stays out of the calendar export, is
included in the DSAR privacy export, and is erased with the round.
| GET | `/api/notifications` | yes | no | `200 { items: [{ id, kind, template, locale, payload, roundId, leadId, createdAt, readAt }], unreadCount }` (all kinds, newest 50) |
| GET | `/api/notifications/preferences` | yes | no | `200` full preferences: per-kind in-app/email switches, locale, time zone, quiet hours, digest, job-match threshold, marketing opt-in, plus legacy `interviewRemindersInAppEnabled` |
| PUT | `/api/notifications/preferences` | yes | yes | Partial update (at least one field, unknown fields rejected); `200` full preferences as above |
| PUT | `/api/notifications/:id/read` | yes | yes | `204`; `404` for an unknown or foreign id |
| PUT | `/api/search-jobs/:id/feedback` | yes | yes | `200 { reason }` |
| GET | `/api/job-sources` | yes | no | `200 { items: [{ id, label, available, unavailableReason }] }` |
| GET | `/api/applications/export` | yes | no | `200 text/csv`, privacy-scoped application records; `?scope=all` includes saved/archived owner leads (9.08) |

The full field list of every body is in the OpenAPI document (`/api/docs/json`, built from
`apps/api/src/openapi.ts`). `apps/api/src/error-handler.test.ts` fails when a registered route is
missing from the tables in this file.

### Searches

| Method | Path                       | Auth | CSRF |
| ------ | -------------------------- | ---- | ---- |
| POST   | `/api/searches`            | yes  | yes  |
| GET    | `/api/searches`            | yes  | no   |
| GET    | `/api/searches/:id`        | yes  | no   |
| POST   | `/api/searches/:id/cancel` | yes  | yes  |
| GET    | `/api/searches/:id/export` | yes  | no   |
| GET    | `/api/searches/:id/events` | yes  | no   |
| DELETE | `/api/searches/:id`        | yes  | yes  | `204`                     |
| DELETE | `/api/searches`            | yes  | yes  | `200 { deleted: number }` |

`POST /api/searches` is idempotent per owner on `idempotencyKey`, enforced by the
`search_owner_key` unique index rather than by a read-then-write check.

`GET /api/searches` lists up to 50 owner-scoped runs, newest first. Each row
includes validated `sourceOutcomes`, or `null` for missing or invalid stored
outcomes. The search history groups them as recent recorded observations, not
live source availability. If present, optional `durationMs` describes elapsed
collection time for that source (integer milliseconds, 0–120,000), not
queue time or the availability of a provider right now. Missing and null
values are both unmeasured; a permission-blocked result cannot carry a
duration. The UI displays a measurement only on the latest observation,
never an older sample in its place. This compatibility change does not start
recording durations. Confirm all API readers accept the field before enabling
any writer; do not roll back to a pre-compatibility reader while timed rows
remain stored. No provider behavior or permission is changed.

`GET /api/searches/:id/events` is the SSE stream. See
[SSE](#server-sent-events).

`DELETE /api/searches/:id` (8.05) deletes one settled run from the owner's
history with its `search_jobs` (job feedback cascades) and `run_events`, in
one transaction. A queued or running run — or one whose outbox command is
still unpublished/running — is `409 SEARCH_STILL_ACTIVE`; cancel first. A
foreign run is 404. `DELETE /api/searches` clears every settled
(completed/partial/failed/cancelled) run under the same guard and returns
how many were deleted; queued/running runs are kept. Saved leads store
their own snapshot and are never removed by either route.

Retention (8.05): the history lists the owner's last 50 runs. Runs are kept
until the owner deletes/clears them or account erasure removes them; there
is no automatic age-based deletion of search history, and none is claimed.
The history UI filters the loaded runs by query text and status and states
this retention rule in en/te/hi.

---

## Owner isolation

Every repository query is scoped by `ownerId` taken from the session. The
database enforces this independently:

- `saved_leads` has a unique `(ownerId, id)` which is the target of
  `lead_history`'s composite foreign key, so history cannot reference another
  owner's lead.
- `resume_results` keys on `(ownerId, uploadId)` against `resume_uploads` for the
  same reason.

A guessed identifier belonging to another owner therefore returns 404, not the
record.

---

## Server-sent events

`GET /api/searches/:id/events`.

- Authorized by session and scoped to the owner, like every other route.
- Events carry a monotonic `sequence` from `run_events`, indexed by
  `(ownerId, runId, sequence)`.
- The client sends `Last-Event-ID` on reconnect and the server resumes after
  that sequence.
- A `progress` payload is `{cursor, type, createdAt, sourceProgress}`.
  `sourceProgress` carries per-source detail (8.06) —
  `{source, state: started|completed|empty|failed, accepted, limited,
errorCode}` — on `SearchSourceStarted`/`SearchSourceCompleted` events and
  is `null` on run-level and legacy events (unknown, never inferred). The
  run detail timeline (`GET /api/searches/:id`) carries the same
  `sourceProgress` per event. Stored detail is re-validated on read.
- Open streams are tracked in a `Map` and aborted on `preClose`, so a shutdown
  does not leak connections.

---

## Market And Pipeline

These are authenticated, owner-scoped, read-only routes derived from the owner's
search observations and saved leads:

| Method | Path                                | Input                                                             |
| ------ | ----------------------------------- | ----------------------------------------------------------------- |
| GET    | `/api/market/postings`              | Optional `limit`, default 50                                      |
| GET    | `/api/market/postings/:fingerprint` | Posting fingerprint, 1-256 characters                             |
| GET    | `/api/market/companies`             | Optional `limit`, default 25                                      |
| GET    | `/api/market/trends`                | Optional `weeks`, default 12, clamped 4-26                        |
| GET    | `/api/pipeline`                     | None                                                              |
| GET    | `/api/pipeline/stalled`             | Optional `days` (default 21, clamped 1-365), `limit` (default 50) |
| GET    | `/api/pipeline/analytics`           | None                                                              |

Market page limits are coerced, floored and capped at 200; non-finite or
non-positive inputs use the default. These are observed owner data, not a
public job corpus or inferred market predictions. `/api/market/trends`
(15.13) returns a weekly time series bucketed from the owner's own
sightings only (`scope: "workspace-only"`): new postings first seen,
distinct companies among them, postings last seen that week and cumulative
postings tracked, with explicit zero weeks and no interpolation. Repost
counts have no per-week date, so they appear only as a total. The insights
UI labels the series workspace-only; it is never presented as market data.

## Resume builder, moderation, audit and privacy requests

| Method | Path                                         | Input                                                                                                |
| ------ | -------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| POST   | `/api/resume-builder/render`                 | Structured document + template id                                                                    |
| POST   | `/api/resume-builder/analyze`                | Structured document + optional job text                                                              |
| POST   | `/api/resume-builder/variant`                | Structured document + job text + template id                                                         |
| POST   | `/api/resume-builder/cover-letter`           | Structured document + role/organization/job text                                                     |
| POST   | `/api/resume-builder/variant/export.pdf`     | Structured document + job text + template id (job variant as PDF)                                    |
| POST   | `/api/resume-builder/export.pdf`             | Structured document + template id                                                                    |
| GET    | `/api/resume-builder/documents`              | None (own saved versions)                                                                            |
| POST   | `/api/resume-builder/documents`              | Document + template + optional group id                                                              |
| GET    | `/api/resume-builder/documents/:id`          | None (own saved version)                                                                             |
| DELETE | `/api/resume-builder/documents/:id`          | None (own saved version)                                                                             |
| GET    | `/api/insights`                              | None (own saved-lead aggregates)                                                                     |
| GET    | `/api/saved-searches`                        | None (own saved searches)                                                                            |
| POST   | `/api/saved-searches`                        | Name + query + schedule + alert switch (max 20)                                                      |
| PATCH  | `/api/saved-searches/:id`                    | Name/query/schedule/alert switch (own only)                                                          |
| DELETE | `/api/saved-searches/:id`                    | None (own only)                                                                                      |
| GET    | `/api/offers`                                | None (own offers, computed breakdowns, decision/deadline state)                                      |
| POST   | `/api/offers`                                | Label + currency + annual components + optional decision status/deadline/note/own-lead link (max 20) |
| PATCH  | `/api/offers/:id`                            | Label/currency/components/decision fields; explicit null clears deadline/lead (own only)             |
| DELETE | `/api/offers/:id`                            | None (own only)                                                                                      |
| GET    | `/api/offers/compare`                        | Two own offer ids; same currency only, cross-currency refused (422)                                  |
| GET    | `/api/offers/:id/negotiation`                | Optional current/target CTC + competing offer id; deterministic guidance, no market data             |
| GET    | `/api/moderation/reports`                    | None (own reports)                                                                                   |
| POST   | `/api/moderation/reports`                    | Subject type/id, reason, optional details                                                            |
| POST   | `/api/moderation/reports/:id/appeal`         | Appeal reason (reporter only, once)                                                                  |
| GET    | `/api/admin/moderation`                      | Optional status filter, limit (moderator+)                                                           |
| GET    | `/api/admin/moderation/quality`              | False-positive summary, recorded outcomes only (moderator+)                                          |
| POST   | `/api/admin/moderation/:id/decision`         | Action + optional note (moderator+); actioned hides subject, dismissed restores                      |
| GET    | `/api/admin/audit`                           | Optional action filter, limit (admin+)                                                               |
| POST   | `/api/account/privacy-requests`              | Type access/erasure/rectification, details                                                           |
| GET    | `/api/account/privacy-requests`              | None (own requests)                                                                                  |
| GET    | `/api/admin/privacy-requests`                | Optional status filter, limit (admin+)                                                               |
| GET    | `/api/admin/me`                              | None (own role + permissions)                                                                        |
| GET    | `/api/admin/users`                           | Optional q search, limit (admin+)                                                                    |
| GET    | `/api/admin/analytics`                       | Aggregate counts only (admin+)                                                                       |
| GET    | `/api/admin/release-status`                  | Runtime release facts + explicit unknowns; checklist counts null (admin+)                            |
| GET    | `/api/admin/system-health`                   | Queue/notification aggregate counts + read-only flag registry; unknowns null (admin+)                |
| GET    | `/api/admin/providers`                       | Read-only provider registry; credential booleans only (admin+)                                       |
| POST   | `/api/admin/users/:id/role`                  | Role (super admin only, audited)                                                                     |
| POST   | `/api/admin/users/:id/suspend`               | Suspended flag (admin+, audited; privileged target needs super admin)                                |
| POST   | `/api/admin/users/:id/reset-credentials`     | Confirm true (admin+, audited; clears password + authenticator, demotes)                             |
| POST   | `/api/account/privacy-requests/:id/withdraw` | None (own open request)                                                                              |
| GET    | `/api/account/privacy-export`                | None (instant self-service, rate-limited)                                                            |
| POST   | `/api/admin/privacy-requests/:id/decision`   | Start/complete/reject (admin+, audited)                                                              |
| POST   | `/api/recruiter/employers`                   | Name + domain (flagged off by default)                                                               |
| POST   | `/api/recruiter/employers/:id/postings`      | Title + description (team permission)                                                                |
| POST   | `/api/recruiter/postings/:id/action`         | Submit/approve/reject/pause/resume/expire/edit                                                       |
| PUT    | `/api/account/recruiter-consent`             | Candidate-owned discoverability consent                                                              |
| GET    | `/api/recruiter/candidates`                  | Consenting candidates only, no photo/contact                                                         |
| POST   | `/api/referrals/requests`                    | Referrer id + message (flagged off by default)                                                       |
| POST   | `/api/referrals/requests/:id/decision`       | Accept/decline/introduce/withdraw/revoke                                                             |

Resume-builder render/analyze/variant/cover-letter/PDF routes are
deterministic and call no AI provider; a document is stored only when the
candidate explicitly saves a version (immutable, owner-scoped, at most 100).
Insights aggregate only the caller's saved leads. Privileged roles require a
confirmed authenticator; moderation, privacy and role decisions write
append-only audit entries. Completing erasure requires explicit confirmation
and a different administrator than the account owner, removes stored resume
objects first, then deletes the account and its rows transactionally; the
completed request and audit proof survive with the owner link nulled.

System health (16.14/16.15) returns aggregate counts only — unpublished
outbox commands and their oldest age, command executions and search runs by
status, notification deliveries by status/channel and dead-letter count —
with no personal rows. External queue depth, worker liveness and alerting
are `null` (not measurable from the API process), never estimated. The
feature-flag registry lists the existing environment/registration, recruiter,
referral, email-OTP, legal-acceptance and provider-policy flags with their
current values; it is read-only, so no runtime toggling, targeting or change
audit is claimed, and registration stays closed pending B-03 regardless.

Admin providers (16.13) is a read-only aggregate registry of every known job
source: permitted-use status, enabled/activation state, whether a required
credential is configured (boolean and credential names only, never values),
implementation presence and a summary. Provider health is explicit
`unknown` — no live provider check is made. Nothing on this route or the
/admin page enables or activates a provider; activation needs permitted-use
evidence under B-06, and a configured credential alone never activates a
source.

## What is not here

No public/unauthenticated job browsing, skills aggregates or alerts.
Admin endpoints exist for moderation, audit, privacy execution and role
assignment (moderator/admin/super-admin roles, TOTP required), with the
/admin UI; resume-builder computation is deterministic and storage is
explicit-save only. See OpenAPI at `/api/docs`. The owner-scoped market routes above do not provide a public company
directory.
