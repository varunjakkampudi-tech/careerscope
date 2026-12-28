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

`DELETE /api/account/sessions/:id` answers 404 for an id that is not one of the caller's live
sessions. The revocation is scoped to the caller's own live sessions, so an unknown id, another
user's id and an already revoked or expired id are indistinguishable and no existence is revealed.
`DELETE /api/account/recovery-email` is an idempotent singleton: it always answers
`200 { configured: false }`, and the removal notice is sent only when an address was actually
configured, never on a repeat.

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

| Method | Path                                  | Auth | CSRF        | Notes                                                                                                                                                                                                                                                                     |
| ------ | ------------------------------------- | ---- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/health`                         | no   | no          | Exempt from the auth hook, but rate-limited (429). Returns status only. Exempt from maintenance mode.                                                                                                                                                                     |
| GET    | `/api/session`                        | no   | no          | Returns the current session or absence of one. Limited to 120 reads per minute per client address; users behind one shared address share that budget and get 429 `Too many requests`                                                                                      |
| POST   | `/api/login`                          | no   | Origin only | Test-access account selection only                                                                                                                                                                                                                                        |
| POST   | `/api/otp/request`                    | no   | Origin only | Sign-in or explicitly configured signup challenge                                                                                                                                                                                                                         |
| POST   | `/api/otp/verify`                     | no   | Origin only | Verifies a challenge and establishes an opaque session. A privileged account also needs a current authenticator code (`totpCode`) on either intent when the address already has an account                                                                                |
| POST   | `/api/session/logout`                 | no   | Origin only | Signs out with the refresh cookie after the access cookie has expired; revokes the session family. The web client uses this route                                                                                                                                         |
| GET    | `/api/account/legal`                  | yes  | no          | Terms and privacy acceptance status. Reads are never blocked by a pending acceptance                                                                                                                                                                                      |
| POST   | `/api/account/legal/accept`           | yes  | yes         | Accepts the current terms and privacy versions. An out-of-date version is refused with 409. While an acceptance is pending, every other change returns 403                                                                                                                |
| GET    | `/api/account/recovery-email`         | yes  | no          | Recovery status: configured flag and dates only. The address is never returned                                                                                                                                                                                            |
| POST   | `/api/account/recovery-email/request` | yes  | yes         | Sends a confirmation code to a candidate recovery address. Same reply whether or not a code was sent                                                                                                                                                                      |
| POST   | `/api/account/recovery-email/verify`  | yes  | yes         | Confirms the recovery address with its code. Recovery sign-in is available 72 hours later                                                                                                                                                                                 |
| POST   | `/api/account/totp/setup`             | yes  | yes         | Starts authenticator setup for admin sign-in. Returns the secret once. Refused once an authenticator is confirmed                                                                                                                                                         |
| POST   | `/api/account/totp/confirm`           | yes  | yes         | Confirms the authenticator with a code from the app. Required before an account can be made an admin                                                                                                                                                                      |
| DELETE | `/api/account/recovery-email`         | yes  | yes         | Removes the recovery address and sends a notice to the sign-in address; idempotent repeat answers the same with no notice                                                                                                                                                 |
| POST   | `/api/recovery/request`               | no   | Origin only | Anonymous. Sends a recovery sign-in code to the confirmed recovery address after its cooldown. Same reply whether or not the account exists                                                                                                                               |
| POST   | `/api/recovery/verify`                | no   | Origin only | Anonymous. Verifies a recovery sign-in code and establishes a session; a privileged account also needs a current authenticator code (`totpCode`), and a recovery address that has become a sign-in address is never accepted. Every rejected attempt returns the same 401 |
| POST   | `/api/logout`                         | yes  | yes         |                                                                                                                                                                                                                                                                           |
| POST   | `/api/session/refresh`                | no   | Origin only | Rotates the HttpOnly refresh cookie and returns `{ authenticated: true, csrf }`; reuse of a consumed token revokes the session family                                                                                                                                     |

### Account

| Method | Path                                  | Auth | CSRF | Success                                                                                                                                                                                                         |
| ------ | ------------------------------------- | ---- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/account/sessions`               | yes  | no   | `200 { sessions: [{ id, createdAt, lastUsedAt, deviceLabel, current }] }`                                                                                                                                       |
| DELETE | `/api/account/sessions/:id`           | yes  | yes  | `204`; `404` for an unknown, foreign, already revoked or expired id                                                                                                                                             |
| POST   | `/api/account/sessions/revoke-others` | yes  | yes  | `204`                                                                                                                                                                                                           |
| POST   | `/api/account/email-change/request`   | yes  | yes  | `202 { message, expiresInSeconds }`; `404` when email sign-in is not enabled                                                                                                                                    |
| POST   | `/api/account/email-change/verify`    | yes  | yes  | `200 { verified: "current" or "new", emailChanged }`                                                                                                                                                            |
| GET    | `/api/account/marketing-consent`      | yes  | no   | `200 { optedIn, version }`                                                                                                                                                                                      |
| POST   | `/api/account/marketing-consent`      | yes  | yes  | `200 { optedIn }`                                                                                                                                                                                               |
| GET    | `/api/account/consents`               | yes  | no   | `200 { consents: [{ id, state, recordedAt, version, channels, revoke }], deletion }`                                                                                                                            |
| GET    | `/api/account/consents/receipt`       | yes  | no   | `200` JSON attachment `{ schemaVersion, generatedAt, consents, deletion, note }` — dated consent evidence receipt (12.17)                                                                                       |
| POST   | `/api/account/email-classification`   | yes  | yes  | `200 { category, confidence, signals, scores, detectedEvents, dates, times, linkHosts, actionRequired, deadlineMentioned, suggestedLeadStatus, requiresCandidateConfirmation, needsReview, textStored: false }` |

`GET /api/account/consents` is the consent registry (12.17): the owner's
stored consent states only — latest marketing event, recruiter
discoverability, scheduled-discovery opt-in and saved notification channel
switches — each with the existing endpoint that revokes it (`revoke.method`,
`revoke.path`, `revoke.body`) and whether revocation is available now.
Absent records are `not_recorded`, never inferred from defaults; mailbox
integration is `not_available` because no such consent exists, and
`deletion` names the existing erasure-request route. Recruiter-consent
revocation is unavailable while the recruiter portal flag is off. The
Settings screen shows the registry in en/te/hi with withdraw controls wired
to those endpoints. `GET /api/account/consents/receipt` downloads the same
registry as a dated JSON evidence receipt with no other account data.

`POST /api/account/email-classification` is application email
classification (12.14) and interview/rejection/offer detection (12.15)
over text the candidate pastes (10-8000 chars, strict body). A
deterministic phrase table returns the category (application received,
assessment, interview invitation, offer, rejection, recruiter outreach,
job alert or other), confidence, matched signal ids, detected events
with per-event confidence, explicit dates and times, link host names
only, and action/deadline flags. No mailbox is read and neither the
pasted text nor the result is stored or logged, so there is nothing to
export or erase. A suggested lead status changes nothing until the
candidate approves it on the lead through the candidate-approved
proposal flow (12.16); unclear or tied wording is `other` with
`needsReview: true`. The applications screen shows the check in
en/te/hi.

The executable test-access API returns 404 for registration and password changes,
regardless of REGISTRATION_ENABLED. The isolated legacy regression harness retains
password contracts; it is not a public signup integration. Hosted selection also
requires the staging password and private proxy assertion.

### Profile

| Method | Path                                     | Auth | CSRF |
| ------ | ---------------------------------------- | ---- | ---- |
| GET    | `/api/profile`                           | yes  | no   |
| PUT    | `/api/profile`                           | yes  | yes  |
| GET    | `/api/profile/photo`                     | yes  | no   |
| PUT    | `/api/profile/photo`                     | yes  | yes  |
| DELETE | `/api/profile/photo`                     | yes  | yes  |
| GET    | `/api/preparation`                       | yes  | no   |
| GET    | `/api/preparation/system-design`         | yes  | no   |
| POST   | `/api/preparation/system-design/review`  | yes  | yes  |
| GET    | `/api/preparation/technical`             | yes  | no   |
| POST   | `/api/preparation/technical/review`      | yes  | yes  |
| GET    | `/api/preparation/behavioral`            | yes  | no   |
| POST   | `/api/preparation/behavioral/review`     | yes  | yes  |
| GET    | `/api/preparation/mock-interview`        | yes  | no   |
| POST   | `/api/preparation/mock-interview/review` | yes  | yes  |
| POST   | `/api/application-answers/draft`         | yes  | yes  |
| GET    | `/api/profile/accessibility`             | yes  | no   |
| PUT    | `/api/profile/scheduled-discovery`       | yes  | yes  |
| GET    | `/api/profile/verification-claims`       | yes  | no   |
| POST   | `/api/profile/verification-claims`       | yes  | yes  |
| PUT    | `/api/profile/verification-claims/:id`   | yes  | yes  |
| DELETE | `/api/profile/verification-claims/:id`   | yes  | yes  |
| GET    | `/api/profile/visibility`                | yes  | no   |
| PUT    | `/api/profile/visibility`                | yes  | yes  |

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

| Method | Path                                 | Auth | CSRF | Rate limit  |
| ------ | ------------------------------------ | ---- | ---- | ----------- |
| GET    | `/api/resumes`                       | yes  | no   | —           |
| POST   | `/api/resumes`                       | yes  | yes  | 5 / hour    |
| GET    | `/api/resumes/:id`                   | yes  | no   | —           |
| GET    | `/api/resumes/:id/file`              | yes  | no   | 30 / minute |
| POST   | `/api/resumes/:id/recover`           | yes  | yes  | 10 / hour   |
| POST   | `/api/resumes/:id/cancel`            | yes  | yes  | 20 / minute |
| DELETE | `/api/resumes/:id`                   | yes  | yes  | 20 / minute |
| PUT    | `/api/resumes/:id/corrections`       | yes  | yes  | 30 / minute |
| PUT    | `/api/resumes/:id/skill-corrections` | yes  | yes  | 30 / minute |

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

| Method | Path                                                   | Auth                                                                              | CSRF |
| ------ | ------------------------------------------------------ | --------------------------------------------------------------------------------- | ---- |
| GET    | `/api/application-stages`                              | Your custom application stages with lead counts (9.05)                            |
| POST   | `/api/application-stages`                              | Create a custom stage; unique name, built-in names refused, 20-stage limit (9.05) |
| DELETE | `/api/application-stages/:id`                          | Delete your custom stage; leads unassigned, built-in statuses untouched (9.05)    |
| PUT    | `/api/leads/:id/custom-stage`                          | Assign or clear a lead custom stage; status/evidence unchanged (9.05)             |
| GET    | `/api/leads`                                           | yes                                                                               | no   |
| POST   | `/api/leads`                                           | yes                                                                               | yes  |
| POST   | `/api/leads/manual`                                    | yes                                                                               | yes  | `200 Lead` candidate-entered clipper (Batch 128)  |
| POST   | `/api/leads/bulk-archive`                              | yes                                                                               | yes  | `200 { archived: string[], skipped: string[] }`   |
| GET    | `/api/leads/by-job/:jobId`                             | yes                                                                               | no   |
| GET    | `/api/leads/:id`                                       | yes                                                                               | no   |
| GET    | `/api/leads/:id/history`                               | yes                                                                               | no   |
| GET    | `/api/leads/:id/possible-duplicates`                   | yes                                                                               | no   | `200 { entries: PossibleDuplicateApplication[] }` |
| PUT    | `/api/leads/:id`                                       | yes                                                                               | yes  |
| POST   | `/api/leads/:id/acknowledgement`                       | yes                                                                               | yes  | `200 Lead` with latest `employerAcknowledgement`  |
| POST   | `/api/leads/:id/status-proposals`                      | yes                                                                               | yes  | `201 LeadStatusProposal` from pasted text (12.16) |
| GET    | `/api/leads/:id/status-proposals`                      | yes                                                                               | no   | `200 { items: LeadStatusProposal[], truncated }`  |
| POST   | `/api/leads/:id/status-proposals/:proposalId/decision` | yes                                                                               | yes  | `200 { lead, proposal }` (12.16)                  |
| GET    | `/api/leads/:id/interview-questions`                   | yes                                                                               | no   |

Leads are revisioned like profiles; `PUT` with a stale revision is a 409.
`lead_history` records every revision.

`POST /api/leads/manual` (Batch 128 clipper) takes candidate-entered
`{ title, company, location?, url, description? }` for a posting the
candidate found themselves. The URL must be HTTPS without credentials;
Saving does not fetch or scrape it; it stores source `manual` with no
match score or posted date, and re-saving the same role/company/link
returns the existing lead.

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

Withdrawal (9.07) is part of the same lead update: entering `withdrawn`
requires a candidate-reported `withdrawal` reason (category enum plus an
optional note of at most 500 characters), recorded in CareerScope only —
CareerScope never notifies the employer or withdraws anything externally.
The reason is editable while withdrawn, is cleared when the lead leaves
`withdrawn`, appears in lead history and in the CSV export labelled
candidate-reported, and a reason sent with any other status is refused
with 400. Legacy withdrawn leads without a reason remain readable.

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

Candidate-approved status updates (12.16): `POST /api/leads/:id/status-proposals`
takes `{ text }` (10–8000 chars) of application email text the candidate
pastes. A deterministic phrase classifier proposes `applied`,
`interviewing`, `offer` or `rejected` with a confidence and matched signal
ids; creating a proposal never changes the lead, and a new proposal
supersedes a pending one. The pasted text is never stored — only the
classification, signals, a SHA-256 of the normalised text and its length.
No mailbox is read and nothing is applied anywhere. Unclear or tied text is
`409 STATUS_PROPOSAL_UNCLEAR` and stores nothing; text matching the current
status is `409 STATUS_PROPOSAL_SAME_STATUS`. `GET` lists the owner's
proposals newest first. `POST .../status-proposals/:proposalId/decision`
with `{ decision: 'approve' | 'reject' }` is the only path that moves the
lead, and only while it is still at the revision the proposal was made
against (`409 STATUS_PROPOSAL_STALE` otherwise; an already-decided proposal
is `409 STATUS_PROPOSAL_DECIDED`). Approval labels the history row
`candidate-approved-from-pasted-text`, records candidate-reported
application evidence naming the pasted-text approval when none exists yet,
and clears a withdrawal reason when leaving `withdrawn`. Rejection touches
only the proposal. A foreign lead or proposal is 404.

`GET /api/leads/:id/interview-questions` (11.06) returns deterministic,
rules-based practice questions generated from the caller's own saved posting
only — its title, company and the recorded matched/missing skills
(required gaps before preferred) — labelled `generatedFrom: saved-posting`
with the saved field each question is based on. No model call is made, no
employer facts beyond the saved snapshot are claimed, and these are not the
employer's actual interview questions. A saved posting without a match
breakdown gets title/company questions only, with that limit stated. A
foreign lead is 404; nothing is stored.

Mock interview practice (11.10): `GET /api/preparation/mock-interview`
returns a deterministic ordered session (at most 6 questions with guidance
and suggested minutes) from the caller's own saved posting when `leadId`
is given (foreign lead is 404), otherwise from the generic
technical/behavioral catalogue. `POST
/api/preparation/mock-interview/review` rebuilds that session server-side
and reviews written answers for structure/example/result coverage,
reported as bounded practice coverage — not an employer prediction.
Unknown or duplicate question ids are 400. No model call is made (the
gateway stays disabled; an AI-generated mock remains gated), and answers
are reviewed in memory only, never stored.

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
| PUT | `/api/search-jobs/:id/feedback` | yes | yes | `200 { reason, reportedForReview }` |
| GET | `/api/job-sources` | yes | no | `200 { items: [{ id, label, available, unavailableReason }] }` |
| GET | `/api/applications/export` | yes | no | `200 text/csv`, privacy-scoped application records; `?scope=all` includes saved/archived owner leads (9.08) |

Job feedback (6.10): a `suspicious` reason also opens one moderation
case per reporter and posting (subject is the posting fingerprint, no
free-text details) in the same transaction as the feedback write, and
returns `reportedForReview: true`; repeat reports while a case is open
are idempotent, and a report after a moderator decision opens a fresh
case. Other reasons are personal signals, open no case, and return
`reportedForReview: false`. A report alone never hides the posting or
changes application status; only a moderator decision can hide it.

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
- A reconnect cursor predating the retained window (8.08) receives a
  `reset` event, then a `snapshot` event
  (`{reason, status, retainedFrom, latestCursor}`) naming the run state
  and retained bounds, then the retained events replay from the start;
  the client resynchronises from run detail. Invalid and future cursors
  are 400.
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
| GET    | `/api/market/benchmarks`            | None (own disclosed-salary summary, workspace-only)               |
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
`/api/market/benchmarks` (15.09) summarises employer-disclosed annual
salaries from the owner's own saved leads and search-collected postings
(`job_sightings` stores no salary), deduplicated by fingerprint with
moderated postings excluded. Only disclosed figures with a stated
currency count (range midpoint or single bound, stated as
`valueMethod`); currencies are grouped separately and never converted
or merged, undisclosed postings are excluded from every figure and
reported only in coverage, and a currency group under the minimum
sample of 5 is suppressed to its count with null median/p25/p75. The
response and the Insights UI label it workspace-only and not a market
benchmark; preview returns the honest empty summary.

## Resume builder, moderation, audit and privacy requests

| Method | Path                                                            | Input                                                                                                                                                                                                                                                                                                                                                        |
| ------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| POST   | `/api/resume-builder/render`                                    | Structured document + template id                                                                                                                                                                                                                                                                                                                            |
| POST   | `/api/resume-builder/analyze`                                   | Structured document + optional job text                                                                                                                                                                                                                                                                                                                      |
| POST   | `/api/resume-builder/variant`                                   | Structured document + job text + template id                                                                                                                                                                                                                                                                                                                 |
| POST   | `/api/resume-builder/cover-letter`                              | Structured document + role/organization/job text                                                                                                                                                                                                                                                                                                             |
| POST   | `/api/resume-builder/bullet-rewrite`                            | One bullet ≤600; suggestion + source/fallback + AI quota/cost status (AI off by default, deterministic fallback, manual apply only)                                                                                                                                                                                                                          |
| POST   | `/api/resume-builder/variant/export.pdf`                        | Structured document + job text + template id (job variant as PDF)                                                                                                                                                                                                                                                                                            |
| POST   | `/api/resume-builder/export.pdf`                                | Structured document + template id                                                                                                                                                                                                                                                                                                                            |
| POST   | `/api/resume-builder/portfolio`                                 | Structured document; standalone portfolio HTML download, candidate hosts it, not published                                                                                                                                                                                                                                                                   |
| POST   | `/api/resume-builder/linkedin-checklist`                        | Structured document; checklist from the document only, no LinkedIn access                                                                                                                                                                                                                                                                                    |
| GET    | `/api/resume-builder/documents`                                 | None (own saved versions)                                                                                                                                                                                                                                                                                                                                    |
| POST   | `/api/resume-builder/documents`                                 | Document + template + optional group id                                                                                                                                                                                                                                                                                                                      |
| GET    | `/api/resume-builder/documents/:id`                             | None (own saved version)                                                                                                                                                                                                                                                                                                                                     |
| DELETE | `/api/resume-builder/documents/:id`                             | None (own saved version)                                                                                                                                                                                                                                                                                                                                     |
| GET    | `/api/insights`                                                 | None (own saved-lead aggregates)                                                                                                                                                                                                                                                                                                                             |
| GET    | `/api/saved-searches`                                           | None (own saved searches)                                                                                                                                                                                                                                                                                                                                    |
| POST   | `/api/saved-searches`                                           | Name + query + schedule + alert switch (max 20)                                                                                                                                                                                                                                                                                                              |
| PATCH  | `/api/saved-searches/:id`                                       | Name/query/schedule/alert switch (own only)                                                                                                                                                                                                                                                                                                                  |
| DELETE | `/api/saved-searches/:id`                                       | None (own only)                                                                                                                                                                                                                                                                                                                                              |
| GET    | `/api/offers`                                                   | None (own offers, computed breakdowns, decision/deadline state)                                                                                                                                                                                                                                                                                              |
| POST   | `/api/offers`                                                   | Label + currency + annual components + optional decision status/deadline/note/own-lead link (max 20)                                                                                                                                                                                                                                                         |
| PATCH  | `/api/offers/:id`                                               | Label/currency/components/decision fields; explicit null clears deadline/lead (own only)                                                                                                                                                                                                                                                                     |
| DELETE | `/api/offers/:id`                                               | None (own only)                                                                                                                                                                                                                                                                                                                                              |
| GET    | `/api/offers/compare`                                           | Two own offer ids; cross-currency refused (422) unless explicit candidate FX `fxRate`+`fxDate`+`fxSource` (1 unit of second currency = fxRate units of first); same-currency with FX refused (400)                                                                                                                                                           |
| GET    | `/api/offers/:id/negotiation`                                   | Optional current/target CTC + competing offer id; deterministic guidance, no market data                                                                                                                                                                                                                                                                     |
| GET    | `/api/skill-study-plans`                                        | None (own study plan entries, max 50)                                                                                                                                                                                                                                                                                                                        |
| POST   | `/api/skill-study-plans`                                        | Skill + optional status/target date/note; one entry per skill case-insensitive, no generated content                                                                                                                                                                                                                                                         |
| PATCH  | `/api/skill-study-plans/:id`                                    | Skill/status/target date/note; explicit null clears date/note (own only)                                                                                                                                                                                                                                                                                     |
| DELETE | `/api/skill-study-plans/:id`                                    | None (own only)                                                                                                                                                                                                                                                                                                                                              |
| GET    | `/api/network-contacts`                                         | None (own networking contacts, follow-ups first, max 200)                                                                                                                                                                                                                                                                                                    |
| POST   | `/api/network-contacts`                                         | Name + optional company/role/relationship/email/https profile link/dates/note; one entry per name+company, no discovery or messaging                                                                                                                                                                                                                         |
| PATCH  | `/api/network-contacts/:id`                                     | Contact fields; explicit null clears an optional field (own only)                                                                                                                                                                                                                                                                                            |
| DELETE | `/api/network-contacts/:id`                                     | None (own only)                                                                                                                                                                                                                                                                                                                                              |
| GET    | `/api/moderation/reports`                                       | None (own reports)                                                                                                                                                                                                                                                                                                                                           |
| POST   | `/api/moderation/reports`                                       | Subject type/id, reason, optional details                                                                                                                                                                                                                                                                                                                    |
| POST   | `/api/moderation/reports/:id/appeal`                            | Appeal reason (reporter only, once)                                                                                                                                                                                                                                                                                                                          |
| GET    | `/api/admin/moderation`                                         | Optional status filter, limit (moderator+)                                                                                                                                                                                                                                                                                                                   |
| GET    | `/api/admin/moderation/quality`                                 | False-positive summary, recorded outcomes only (moderator+)                                                                                                                                                                                                                                                                                                  |
| POST   | `/api/admin/moderation/:id/decision`                            | Action + optional note (moderator+); actioned hides subject, dismissed restores                                                                                                                                                                                                                                                                              |
| POST   | `/api/admin/moderation/:id/investigations`                      | Summary (moderator+, 16.08); one active investigation per case, audited                                                                                                                                                                                                                                                                                      |
| GET    | `/api/admin/investigations`                                     | Optional status filter, limit (moderator+, 16.08); evidence notes internal only                                                                                                                                                                                                                                                                              |
| POST   | `/api/admin/investigations/:id/evidence`                        | Bounded evidence note (moderator+, 16.08); secret-shaped text refused, audited                                                                                                                                                                                                                                                                               |
| POST   | `/api/admin/investigations/:id/transition`                      | Start/decide/close/reopen + outcome (moderator+, 16.08); decide needs evidence, audited                                                                                                                                                                                                                                                                      |
| GET    | `/api/admin/audit`                                              | Optional action filter, limit (admin+)                                                                                                                                                                                                                                                                                                                       |
| POST   | `/api/account/privacy-requests`                                 | Type access/erasure/rectification, details                                                                                                                                                                                                                                                                                                                   |
| GET    | `/api/account/privacy-requests`                                 | None (own requests)                                                                                                                                                                                                                                                                                                                                          |
| GET    | `/api/admin/privacy-requests`                                   | Optional status filter, limit (admin+)                                                                                                                                                                                                                                                                                                                       |
| GET    | `/api/admin/me`                                                 | None (own role + permissions)                                                                                                                                                                                                                                                                                                                                |
| GET    | `/api/admin/users`                                              | Optional q search, limit (admin+)                                                                                                                                                                                                                                                                                                                            |
| GET    | `/api/admin/analytics`                                          | Aggregate counts only (admin+)                                                                                                                                                                                                                                                                                                                               |
| GET    | `/api/admin/analytics/export`                                   | Aggregate counts as CSV download (admin+)                                                                                                                                                                                                                                                                                                                    |
| GET    | `/api/admin/release-status`                                     | Runtime release facts + explicit unknowns; checklist counts null (admin+)                                                                                                                                                                                                                                                                                    |
| GET    | `/api/admin/system-health`                                      | Queue/notification aggregate counts + read-only flag registry; unknowns null (admin+)                                                                                                                                                                                                                                                                        |
| GET    | `/api/admin/providers`                                          | Read-only provider registry; credential booleans only (admin+)                                                                                                                                                                                                                                                                                               |
| GET    | `/api/admin/ai-usage`                                           | Read-only AI usage/billing registry with ledger-vs-counter settlement reconciliation and drift alerts (report-only); no secret values, billing not configured (admin+)                                                                                                                                                                                       |
| POST   | `/api/admin/users/:id/role`                                     | Role (super admin only, audited)                                                                                                                                                                                                                                                                                                                             |
| POST   | `/api/admin/users/:id/suspend`                                  | Suspended flag (admin+, audited; privileged target needs super admin)                                                                                                                                                                                                                                                                                        |
| POST   | `/api/admin/users/:id/reset-credentials`                        | Confirm true (admin+, audited; clears password + authenticator, demotes)                                                                                                                                                                                                                                                                                     |
| GET    | `/api/account/privacy-requests/:id/receipt`                     | None (own request receipt download)                                                                                                                                                                                                                                                                                                                          |
| POST   | `/api/account/privacy-requests/:id/withdraw`                    | None (own open request)                                                                                                                                                                                                                                                                                                                                      |
| GET    | `/api/account/privacy-export`                                   | None (instant self-service, rate-limited)                                                                                                                                                                                                                                                                                                                    |
| POST   | `/api/admin/privacy-requests/:id/decision`                      | Start/complete/reject (admin+, audited)                                                                                                                                                                                                                                                                                                                      |
| GET    | `/api/recruiter/dashboard`                                      | Membership-scoped employer summary + posting counts (flagged off by default)                                                                                                                                                                                                                                                                                 |
| GET    | `/api/recruiter/analytics`                                      | Aggregate own-pipeline stage counts + hire rate (null when empty), `employerId` query, member + `candidates:search` (flagged off)                                                                                                                                                                                                                            |
| GET    | `/api/recruiter/employers/:id/applicants`                       | Own-employer applicant review (max 100, most recently updated), member + `candidates:search`, reference/status/stage + consent-gated skills only (flagged off)                                                                                                                                                                                               |
| GET    | `/api/recruiter/employers/:id/profile`                          | Company profile, any member incl. viewer, member-visible only, no public page (flagged off)                                                                                                                                                                                                                                                                  |
| PATCH  | `/api/recruiter/employers/:id/profile`                          | Edit description/industry/headquarters/https website, member + `team:manage` (admin+), at least one field; audited `employer.profile.update` field names only (flagged off)                                                                                                                                                                                  |
| POST   | `/api/recruiter/employers`                                      | Name + domain (flagged off by default); audited `employer.create`                                                                                                                                                                                                                                                                                            |
| POST   | `/api/recruiter/employers/:id/verification-request`             | Owner only (`employer:manage`); unverified/rejected/suspended → pending, else 409; audited `employer.verification.request` (flagged off)                                                                                                                                                                                                                     |
| GET    | `/api/admin/employers`                                          | Verification queue, optional `status` filter, oldest first (`employers:read`, admin+; flagged off)                                                                                                                                                                                                                                                           |
| POST   | `/api/admin/employers/:id/verification`                         | Decision verified/rejected/suspended (`employers:decide`, admin+; flagged off); audited `employer.verification.decision`, then notifies employer owners/admins                                                                                                                                                                                               |
| GET    | `/api/recruiter/employers/:id/postings`                         | Own-employer posting list (max 100), member + `postings:read`, `submittedBySelf` only, no candidate data (flagged off)                                                                                                                                                                                                                                       |
| POST   | `/api/recruiter/employers/:id/postings`                         | Title + description (team permission); audited `employer.posting.create`                                                                                                                                                                                                                                                                                     |
| POST   | `/api/recruiter/postings/:id/action`                            | Submit/approve/reject/pause/resume/expire/edit; audited `employer.posting.action`; approve/reject notifies other owners/admins (flagged off)                                                                                                                                                                                                                 |
| PATCH  | `/api/recruiter/postings/:id`                                   | Edit title/description/expiry, draft/rejected/paused only else 409; audited `employer.posting.edit` (flagged off)                                                                                                                                                                                                                                            |
| PUT    | `/api/account/recruiter-consent`                                | Candidate-owned discoverability consent; audited `recruiter.consent.update`                                                                                                                                                                                                                                                                                  |
| GET    | `/api/recruiter/candidates`                                     | Consenting candidates only, no photo/contact                                                                                                                                                                                                                                                                                                                 |
| POST   | `/api/recruiter/candidates/match`                               | Consent-gated skill-coverage ranking, verified employer + `candidates:search` (flagged off)                                                                                                                                                                                                                                                                  |
| GET    | `/api/recruiter/invitations`                                    | Candidate's own invitations only (max 100, newest first), employer claimed name/domain + verification status, status/stage/timestamps, no other-party identity (flagged off)                                                                                                                                                                                 |
| POST   | `/api/recruiter/invitations`                                    | Invite consenting candidate, verified employer + `candidates:search`, duplicate pair 409; audited `recruiter.invitation.create` (flagged off)                                                                                                                                                                                                                |
| POST   | `/api/recruiter/invitations/:id/decision`                       | Candidate-owner only accept/decline (others 404), accept → screening, decline → withdrawn stage; audited `recruiter.invitation.decision` (flagged off)                                                                                                                                                                                                       |
| POST   | `/api/recruiter/invitations/:id/withdraw`                       | Employer member + `candidates:search`, sent/accepted → withdrawn; audited `recruiter.invitation.withdraw` (flagged off)                                                                                                                                                                                                                                      |
| POST   | `/api/recruiter/invitations/:id/pipeline`                       | Employer member + `candidates:search`, accepted only, screening/interview/offer/hired/rejected; audited `recruiter.invitation.pipeline` (flagged off)                                                                                                                                                                                                        |
| POST   | `/api/recruiter/invitations/:id/messages`                       | Participant-only message on accepted invitation (candidate or member + `candidates:search`, others 404), body 1-2000, thread cap 200, `mine` only; audited `recruiter.message.create` (flagged off)                                                                                                                                                          |
| GET    | `/api/recruiter/invitations/:id/messages`                       | Participant-only thread read while accepted, chronological max 200, `mine` only, others/non-accepted plain 404 (flagged off)                                                                                                                                                                                                                                 |
| GET    | `/api/referrals/directory`                                      | Consenting-referrer directory: available verified referrers, company name/domain + reference only, optional `q` company filter (flagged off)                                                                                                                                                                                                                 |
| GET    | `/api/referrals/requests`                                       | Participant-scoped list, newest first, capped 100, no other-party identity (flagged off)                                                                                                                                                                                                                                                                     |
| POST   | `/api/referrals/requests`                                       | Referrer id + message (flagged off by default)                                                                                                                                                                                                                                                                                                               |
| POST   | `/api/referrals/requests/:id/decision`                          | Accept/decline/introduce/withdraw/revoke                                                                                                                                                                                                                                                                                                                     |
| POST   | `/api/referrals/requests/:id/outcome`                           | Candidate-confirmed outcome, forward only, audited `referral.outcome.update` (flagged off)                                                                                                                                                                                                                                                                   |
| POST   | `/api/recruiter/invitations/:id/schedule`                       | Propose future ≤8h interview window, accepted invitation in screening/interview; audited `recruiter.schedule.propose` (flagged off)                                                                                                                                                                                                                          |
| GET    | `/api/recruiter/invitations/:id/schedules`                      | Participant-only schedule list, others plain 404 (flagged off)                                                                                                                                                                                                                                                                                               |
| POST   | `/api/recruiter/schedules/:id/decision`                         | Candidate confirms/declines, candidate or employer member cancels; audited `recruiter.schedule.decision` (flagged off)                                                                                                                                                                                                                                       |
| POST   | `/api/referrals/requests/:id/messages`                          | Participant-only message after acceptance + both consents, paid wording refused, response carries `mine` only (never `senderId`); audited `referral.message.create` without body (flagged off)                                                                                                                                                               |
| GET    | `/api/referrals/requests/:id/messages`                          | Participant-only thread read while accepted/introduced/completed, `mine` is the only sender signal, others plain 404 (flagged off)                                                                                                                                                                                                                           |
| GET    | `/api/recruiter/employers/:id/audit/export`                     | Employer audit history as CSV (newest first, cap 1000), same allowlisted rows as the history list, formula-prefix neutralised, no actor/candidate/member identifiers, member + `audit:read` (admin+) (flagged off)                                                                                                                                           |
| GET    | `/api/recruiter/employers/:id/members`                          | Team list, member + `team:manage`, identifiers/roles only (flagged off)                                                                                                                                                                                                                                                                                      |
| GET    | `/api/recruiter/employers/:id/audit`                            | Employer audit history (pages of 100, newest first, `?before=<nextCursor>` for older), member + `audit:read` (admin+), employer-scoped employer/recruiter actions, allowlisted state only, no actor/candidate/member identifiers (flagged off)                                                                                                               |
| POST   | `/api/recruiter/employers/:id/members`                          | Add existing user, duplicate/full-team 409, unknown user 404; audited `employer.member.add` (flagged off)                                                                                                                                                                                                                                                    |
| PATCH  | `/api/recruiter/employers/:id/members/:userId`                  | Change member role, owner-role changes owner-only, last-owner demotion 409; audited `employer.member.role` (flagged off)                                                                                                                                                                                                                                     |
| DELETE | `/api/recruiter/employers/:id/members/:userId`                  | Remove member, owner removal owner-only, last-owner removal 409; audited `employer.member.remove` (flagged off)                                                                                                                                                                                                                                              |
| GET    | `/api/recruiter/employers/:id/member-invitations`               | Team invitation list, member + `team:manage`, identifiers/roles/status/expiry only (flagged off)                                                                                                                                                                                                                                                             |
| POST   | `/api/recruiter/employers/:id/member-invitations`               | Invite existing user with a role, 7-day in-app invite, duplicate/full-team 409; audited `employer.member.invite` (flagged off)                                                                                                                                                                                                                               |
| DELETE | `/api/recruiter/employers/:id/member-invitations/:invitationId` | Revoke pending invitation, owner-role invite owner-only; audited `employer.member.invite.revoke` (flagged off)                                                                                                                                                                                                                                               |
| GET    | `/api/recruiter/member-invitations`                             | Pending team invitations for your account, employer name and stated role (flagged off)                                                                                                                                                                                                                                                                       |
| POST   | `/api/recruiter/member-invitations/:id/respond`                 | Accept (creates membership) or decline your invitation; others plain 404 (flagged off)                                                                                                                                                                                                                                                                       |
| GET    | `/api/referrals/profile`                                        | Own referrer profile or null, open requests + `canSignal` (flagged off)                                                                                                                                                                                                                                                                                      |
| POST   | `/api/referrals/profile`                                        | Claim company + work email (domain only stored), pending, verified re-claim 409; audited `referral.verification.request` (flagged off)                                                                                                                                                                                                                       |
| GET    | `/api/admin/referrers`                                          | Referrer verification queue, optional `status` filter, oldest first (`referrers:read`, admin+; flagged off)                                                                                                                                                                                                                                                  |
| POST   | `/api/admin/referrers/:id/verification`                         | Decision verified/rejected/suspended (`referrers:decide`, admin+; flagged off); association only on domain match; audited `referral.verification.decision`                                                                                                                                                                                                   |
| GET    | `/api/account/verification`                                     | Own candidate attestation claim or `none` (claims-only; `verified_claim` = claim reviewed, identity not verified)                                                                                                                                                                                                                                            |
| POST   | `/api/account/verification`                                     | Submit/re-submit attestation, both confirmations true + optional statement ≤500, from none/rejected/withdrawn else 409; audited `candidate.verification.request`                                                                                                                                                                                             |
| POST   | `/api/account/verification/withdraw`                            | Withdraw pending/reviewed claim, clears statement + confirmations, none 404, other states 409; audited `candidate.verification.withdraw`                                                                                                                                                                                                                     |
| GET    | `/api/admin/candidates`                                         | Candidate claim review queue, optional `status` filter, oldest submission first (`candidates:read`, admin+); attestation + state only, no identity fields                                                                                                                                                                                                    |
| POST   | `/api/admin/candidates/:id/verification`                        | Decision verified_claim/rejected/suspended (`candidates:decide`, admin+); audited `candidate.verification.decision`                                                                                                                                                                                                                                          |
| GET    | `/api/content/guides`                                           | Published content guides, newest first (public, no account; published snapshot, or a scheduled snapshot once due, drafts never exposed)                                                                                                                                                                                                                      |
| GET    | `/api/content/guides/:slug`                                     | One published guide from its snapshot (public; scheduled snapshot only once due, previous snapshot live until then); unpublished/archived/unknown slug is a plain 404                                                                                                                                                                                        |
| GET    | `/api/admin/content`                                            | Content entries with editorial state, validation problems and next transitions (`content:read`, admin+)                                                                                                                                                                                                                                                      |
| POST   | `/api/admin/content`                                            | Create a draft guide, strict bounded plain-text sections (`content:write`, admin+); duplicate slug 409; audited `content.entry.create`                                                                                                                                                                                                                       |
| PATCH  | `/api/admin/content/:id`                                        | Edit a draft working copy only, else 409; published snapshot untouched (`content:write`, admin+); audited `content.entry.update`                                                                                                                                                                                                                             |
| POST   | `/api/admin/content/:id/transition`                             | Draft/review/schedule/publish/archive transitions; scheduling takes a future `publishAt` within 366 days (refused for other moves) and freezes a scheduled snapshot served once due; review, publish and scheduling require complete placeholder-free copy; publish snapshots the working copy (`content:write`, admin+); audited `content.entry.transition` |
| PUT    | `/api/referrals/profile/availability`                           | Own availability; on only when verified + association verified + below cap else 409, off always; audited `referral.availability.update` (flagged off)                                                                                                                                                                                                        |

Resume-builder render/analyze/variant/cover-letter/PDF routes are
deterministic and call no AI provider; a document is stored only when the
candidate explicitly saves a version (immutable, owner-scoped, at most 100).
Bullet rewrite (10.07/10.14) is the one AI-capable route:
`POST /api/resume-builder/bullet-rewrite` takes one bullet (≤600 chars,
strict body), is authenticated, CSRF-checked and rate-limited per candidate
(30/minute), and returns the suggestion with `source`
(`ai`/`deterministic`), `fallbackReason`, deterministic `changes`,
`requiresCandidateConfirmation: true`, `textStored: false` and an `ai`
object (enabled/state, this request's settled cost, in-process quota
status in micro-USD under the US$1 hard cap and the caller's per-user
daily quota `userDaily` — 50,000 micro-USD per UTC day, cap/spent/
remaining, scope `per-user-daily` — zero-data-retention required;
no credential or model details). The gateway singleton is built from the
environment once in the API process and is disabled unless explicitly
enabled — with AI off, unavailable, out of shared budget or out of the
caller's daily quota the deterministic rules answer and no provider call
is made; settled cost is recorded against the caller's daily counter
(day, cost and attempt count only, never bullet text); AI wording that invents facts is
rejected to the deterministic suggestion. The bullet is never stored or
logged and nothing changes until the candidate copies a suggestion into
their resume themselves. Preview runs the deterministic rules locally and
reports AI off.
Insights aggregate only the caller's saved leads. Privileged roles require a
confirmed authenticator; moderation, privacy and role decisions write
append-only audit entries. Completing erasure requires explicit confirmation
and a different administrator than the account owner, removes stored resume
objects first, then deletes the account and its rows transactionally; the
completed request and audit proof survive with the owner link nulled.

Recruiter dashboard (13.04) is flagged off by default: while
`RECRUITER_PORTAL_ENABLED` is off, `GET /api/recruiter/dashboard` refuses
with 403 before any dashboard query. When enabled it returns only employers
the caller is a member of (at most 100), each with id, name, domain,
verification status, the caller's team role, total postings and posting
counts by the schema's actual statuses (`draft`, `pending_approval`,
`published`, `paused`, `expired`, `rejected`). No candidate, contact or
photo data is selected. The web route `/recruiter` is direct-only (no
navigation entry while gated) and shows an honest unavailable state on 403.

Applicant review (13.08) and company profiles (13.03): all three
routes refuse with 403 while the recruiter portal flag is off,
before any database touch. `GET /api/recruiter/employers/:id/applicants`
is rate-limited like analytics and, when enabled, only an employer
member with `candidates:search` (recruiter and above; viewer and
non-member are refused before any pipeline query) lists that
employer's invitations (at most 100, most recently updated first):
invitation id, candidate reference id only, status, pipeline stage
and timestamps. Skills from the candidate's profile preferences are
included only while the candidate's recorded consent is discoverable
and not withdrawn; `consentState` is `discoverable`, `withdrawn` or
`not_recorded` from that recorded row and is never inferred from the
invitation. Name, photo and contact details are never selected.
The `/recruiter` dashboard shows the panel per employer for
recruiter-and-above roles in en/te/hi, with skills or an honest
consent note, empty/error states, and stage-advance buttons for
accepted invitations offering only the legal next stages
(screening → interview → offer → hired, plus rejected from
screening/interview/offer) through the existing pipeline route.
`GET /api/recruiter/employers/:id/profile` returns the company
profile (description ≤2000, industry ≤120, headquarters ≤200,
website ≤500, migration `0026_employer_company_profile`) to any
member, viewer included; the profile is member-visible only and
there is no public company page. `PATCH` on the same path requires
`team:manage` (admin and above, owner included — chosen over
`employer:manage` alone so an admin who runs the team can keep the
profile current), at least one field, null clears a field, and a
website must be an https URL (`http` and `javascript:` are refused
with 400). Each edit records an `employer.profile.update` audit
entry in the same transaction with edited field names only, never
the profile text. The dashboard shows the profile per employer
(website as a `rel="noreferrer"` link) with an edit form for
admin/owner and a read-only note for viewer/recruiter. Preview
refuses the applicants and profile routes with 403 and invents
nothing. There is no resume or contact review: applicant review
shows reference, status, stage and consent-gated skills only.

Job creation/drafts (13.05) and approval/publishing (13.06):
`GET /api/recruiter/employers/:id/postings` refuses with 403 while the
recruiter portal flag is off, before any database query. When enabled,
only an employer member with `postings:read` (viewer and above) reads
that employer's postings (at most 100, most recently updated first):
id, title, description, status, expiry and timestamps, plus
`submittedBySelf` so the approval screen can explain the four-eyes
rule without naming the submitter. No candidate, contact or photo
data is selected. The `/recruiter` dashboard shows the list per
employer in en/te/hi with a draft creation form for
recruiter-and-above roles (viewer is read-only) and the lifecycle
actions the server allows for each status — submit, approve/reject,
pause, resume, expire, return to draft — through the existing
`POST .../postings` and `POST /api/recruiter/postings/:id/action`
routes. Approving is disabled with an explanation when the caller
submitted the posting, lacks the publish role, or the employer is not
verified; the API enforces all of it server-side regardless. Preview
refuses the postings list with 403 like the dashboard and refuses
writes, so no posting is invented or pretend-saved.

Posting field editing (13.07) and consenting candidate search UI
(13.09): `PATCH /api/recruiter/postings/:id` refuses with 403 while
the recruiter portal flag is off, before any database query, and is
rate-limited. When enabled, an employer member with `postings:write`
(recruiter and above) may edit title, description and expiry of a
draft, rejected or paused posting — at least one field, same bounds
as creation, a null expiry clears it and a set expiry must be in the
future. Editing a rejected or paused posting returns it to draft and
clears the submitter and approver, so approval (four-eyes included)
starts fresh; published, pending-approval and expired postings are
409, so a live posting is never silently changed. The edit records an
`employer.posting.edit` audit entry in the same transaction with
identifiers, state and edited field names only, never the posting
text. The `/recruiter` dashboard shows an edit form (title,
description, optional expiry date) for editable postings in en/te/hi,
with the return-to-draft consequence stated for rejected and paused
postings; a viewer gets no form. The same dashboard adds a consenting
candidate search panel per employer for recruiter-and-above roles,
through the existing `POST /api/recruiter/candidates/match`: required
and preferred skill inputs, ranked results showing candidate
reference, match score and matched/missing skills only — no name,
photo or contact details exist in the response to show — with honest
empty and error states, and a verified-employer note instead of a
form when the employer is not verified. While the flag is off the
dashboard shows only the unavailable state, and preview refuses the
match and edit writes, so no candidate or posting is invented.

Employer audit history (13.16): employer create, posting create, posting
action, posting field edit and candidate consent update each write an
append-only `audit_logs` entry (`employer.create`,
`employer.posting.create`, `employer.posting.action`,
`employer.posting.edit`, `recruiter.consent.update`) in the same
transaction as the change. Metadata carries identifiers and state only —
never candidate contact details, photos, posting text or employer
name/domain — and passes through the same secret redaction as Stage 16
audit entries. While the portal flag is off every route still refuses with
403 before any database or audit touch. Employer admins read the recent
history through `GET /api/recruiter/employers/:id/audit` (Batch 64,
`audit:read`, newest 100 employer-scoped entries, allowlisted state
only); the full entries remain visible through the admin audit log.

Employer verification (16.06) and recruiter notifications (12.06):
the employer owner requests review
(`POST /api/recruiter/employers/:id/verification-request`,
unverified/rejected/suspended → pending, anything else 409), and an
administrator works the queue (`GET /api/admin/employers?status=`,
`employers:read`) and decides
(`POST /api/admin/employers/:id/verification`, `employers:decide`;
pending → verified/rejected, verified → suspended, anything else
409, row locked `FOR UPDATE`). Request and decision each write an
audit entry in the same transaction as the status change. No
identity documents are collected or stored; the decision is on the
claimed name/domain only and proves no document or domain control.
In the same transaction, the employer's owners and admins are
notified through the `recruiter` notification kind
(`recruiter_update` fixed copy en/te/hi, identifier-only payload,
dedupe key per employer and decision), respecting their per-kind
in-app/email switches (migration `0023_recruiter_notifications`),
quiet hours and digest settings; an enqueue failure rolls the
audited decision back with it, so a decision never commits with its
notification lost and can simply be retried. While the portal flag is
off every one of these routes refuses with 403 before any database
touch, so no verification or notification producer is reachable.
Posting decisions notify the same way (Batch 66): approving or
rejecting a posting (`POST /api/recruiter/postings/:id/action`)
notifies the employer's other owners and admins — never the actor
or recruiter/viewer members — with an identifier-only
`{employerId, postingId}` payload, recipients read and notifications
enqueued inside the decision transaction (an enqueue failure rolls
the decision back for retry); the dedupe key
carries the decision time, so a repeated decision in a later cycle
notifies again. Submit, pause, resume, expire and edit notify
nobody.

Recruiting analytics (13.14) and referral outcome tracking (14.09):
`GET /api/recruiter/analytics?employerId=` refuses with 403 while the
recruiter portal flag is off, before any database query. When enabled,
only an employer member with `candidates:search` (recruiter and above;
a viewer or non-member is 403 before the pipeline query) reads
aggregate counts by pipeline stage over that employer's own
`recruiter_invitations` rows. Only `pipeline_stage` is selected — no
candidate identity, contact or photo data — and `hireRate` is `null`
(unknown) for an empty pipeline, never 0%. The `/recruiter` dashboard
shows the same summary per employer in en/te/hi for recruiter-and-above
roles; preview refuses it like the dashboard.
`POST /api/referrals/requests/:id/outcome` refuses with 403 while the
referrals flag is off, before any database touch. Only the candidate
who owns the request may confirm an outcome, explicitly with
`confirmed: true` (`unknown` is not writable); the referrer and
everyone else get a plain 404. Outcomes move forward only through
`applied`, `interviewing`, `offer`, `hired` or `not_progressed`
(`hired`/`not_progressed` terminal), only while the request is
accepted, introduced or completed; illegal moves are 409, nothing is
inferred from silence, and each update writes a
`referral.outcome.update` audit entry (state only) in the same
transaction. The `/referrals` screen records the outcome (Batch 54).

Invitation lifecycle (13.11) and talent pipeline (13.12): all routes
refuse with 403 while the recruiter portal flag is off,
before any database touch. `GET /api/recruiter/invitations` lists
only invitations addressed to the signed-in candidate (at most 100,
newest first), each with the employer claimed name and domain, its
verification status, invitation status, pipeline stage and
timestamps; no other candidate, recruiter identity, contact or photo
data is selected or returned. The direct-only `/invitations` screen
(no navigation entry while gated) lists them in en/te/hi, offers
accept/decline only while `sent`, and opens the message thread only
while `accepted`; the parser drops identity fields and preview
refuses the list and decision routes with 403.
`POST /api/recruiter/invitations`
(`{employerId, candidateId}`, rate-limited) requires a verified
employer and a team member with `candidates:search`; only a
candidate whose recorded consent is discoverable and not withdrawn
can be invited — a non-consenting or unknown candidate is one plain
404, inviting yourself is 400, and an existing invitation for the
same employer/candidate pair is 409 (unique index, race included).
New invitations start `sent` at pipeline stage `invited`.
`POST /api/recruiter/invitations/:id/decision` (`accept`/`decline`)
is candidate-owner only — the employer and everyone else get a plain
404; accepting moves the pipeline `invited → screening`, declining
moves it to `withdrawn` (never `rejected`).
`POST /api/recruiter/invitations/:id/withdraw` lets an employer
member with `candidates:search` withdraw a `sent` or `accepted`
invitation, moving the stage to `withdrawn` with it.
`POST /api/recruiter/invitations/:id/pipeline` (`{stage}`) moves an
`accepted` invitation through `screening`, `interview`, `offer`,
`hired` or `rejected` with no skipped stages; `sourced`, `invited`
and `withdrawn` are not settable there. Every move is
transition-validated through core `invitationTransition` /
`pipelineTransition` (illegal moves 409, row locked `FOR UPDATE`)
and writes its audit entry (`recruiter.invitation.create` /
`.decision` / `.withdraw` / `.pipeline`, identifiers and state only)
in the same transaction. No candidate contact or photo data is selected or
returned by any of these routes. The dashboard applicant panel
(13.08) offers the legal next pipeline stages for accepted
invitations, and the candidate side is the `/invitations` screen
above.

Recruiter messaging (13.11): `POST` and `GET`
`/api/recruiter/invitations/:id/messages` refuse with 403 while the
recruiter portal flag is off, before any database touch (migration
`0027_recruiter_messages`; rows cascade with the invitation and
sender accounts). Only the invited candidate or an employer team
member with `candidates:search` is a participant; everyone else,
viewer members included, gets a plain 404. Writing (strict
`{body}` 1-2000 trimmed, rate-limited, thread capped at 200
messages) is open only while the invitation is `accepted` — any
other status is 409 — and reading stays open while `accepted`
(a hired or rejected pipeline stage keeps that status), otherwise
a plain 404. Responses carry `mine` as the only sender signal;
no sender identifier, name, contact or photo data is selected or
returned, and the body never enters audit metadata
(`recruiter.message.create` records employer/candidate identifiers
and which side sent it, in the same transaction). The privacy
export includes recruiter messages the owner sent
(`recruiterMessagesSent`). The `/recruiter` dashboard shows a
message-thread toggle per accepted applicant for
recruiter-and-above roles in en/te/hi, with honest empty/error
states; the parser drops identity fields and preview refuses both
routes with 403. The candidate side is the direct-only
`/invitations` screen, which shows the same thread toggle per
accepted invitation with `mine` as the only sender signal.

Employer registration (13.01) and verification request (13.02),
employer side: the `/recruiter` dashboard shows a create-employer
form (name, domain) once the dashboard loads, wired to the
existing `POST /api/recruiter/employers`; on success it refetches
and states verification is pending review and nothing has been
published. While the portal flag is off the unavailable state
stands alone and the form is unreachable; preview refuses
`POST /api/recruiter/employers` with 403. Per employer, only the
owner (`employer:manage` server-side; admin is not enough) sees a
verification-request button while the status is `unverified`,
`rejected` or `suspended`, wired to the existing
`POST /api/recruiter/employers/:id/verification-request`, with a
pending-until-an-administrator-decides note and no identity
documents collected. Parsers accept only the honest
`unverified`/`pending` results and drop unknown fields; preview
refuses the verification-request route with 403.

Interview scheduling (13.13) and referral messaging (14.06): all five
routes refuse with 403 while their flag is off, before any database
touch. `POST /api/recruiter/invitations/:id/schedule` lets a verified
employer's team member with `candidates:search` propose a future
window of up to 8 hours (valid time zone, video/phone/in-person,
participant-only details up to 500 characters, at most 10 open
proposals) only for an accepted invitation in screening or interview;
proposing books nothing on the candidate's behalf.
`GET /api/recruiter/invitations/:id/schedules` is participant-only
(candidate or employer member with `candidates:search`, others plain
404). `POST /api/recruiter/schedules/:id/decision` lets only the
candidate confirm or decline; the candidate or an employer member may
cancel; terminal or already-started schedules are 409. Proposal and
decision write `recruiter.schedule.propose` / `.decision` audit
entries in the same transaction, identifiers and state only — details
never enter audit metadata. No calendar invite is sent. The
scheduling UI (Batch 63) is a shared participant-only panel on the
candidate invitations screen and the employer applicant review:
proposals are offered only to verified employers for accepted
invitations in screening/interview, confirm/decline only to the
candidate, cancel to either side before the start, parsers drop
candidate/employer account references, and preview refuses the
schedule routes with 403.
`POST /api/referrals/requests/:id/messages` and its `GET` are
participant-only: writing opens only after acceptance with consent
from both sides (pending/closed 409, non-participants plain 404,
paid-referral wording 403, thread capped at 200 messages), reading
stays open while accepted, introduced or completed. The message body
never enters audit metadata (`referral.message.create` records only
which side sent it), revocation deletes the whole thread in the same
transaction as the status change, and the privacy export includes
messages the owner sent and schedules proposed to the owner as
candidate. The `/referrals` screen shows the message thread
(Batch 54).

Team member invitations (13.15, Batch 91):
`GET /api/recruiter/employers/:id/member-invitations` lists invitations
for team managers, `POST /api/recruiter/employers/:id/member-invitations`
invites an existing account with a stated role (team:manage; owner-role
invites are owner-only; unknown user 404; existing member, pending
invite or a full team counting pending invites 409), and
`DELETE /api/recruiter/employers/:id/member-invitations/:invitationId`
revokes a pending invite. `GET /api/recruiter/member-invitations` lists
the signed-in account's pending invites with the inviting employer name,
and `POST /api/recruiter/member-invitations/:id/respond` accepts
(creating the membership) or declines; anyone else's invitation is a
plain 404 and expired or non-pending invites are 409. Invitations
expire after seven days, are in-app only (no email or message is
sent), and every step is audited in the same transaction. All five
routes refuse 403 while the portal flag is off, before any database
touch.

Team permissions management (13.15) and referral availability
self-service (14.03): all six routes refuse with 403 while their flag
is off, before any database touch.
`GET /api/recruiter/employers/:id/members` lists a team's members
(identifiers and team roles only — no name, contact or photo data)
for a member with `team:manage` (admin and above; viewer and
non-member are 403). `POST` on the same path adds an existing user
(unknown user plain 404, existing member 409, team capped at 100
members) and sends no invitation or message.
`PATCH /api/recruiter/employers/:id/members/:userId` changes a
member's role and `DELETE` removes a member (unknown member plain
404). Only an owner can grant, remove or demote the owner role, and
the last owner can never be removed or demoted (409), so an employer
always keeps an owner. Writes lock the employer row and record
`employer.member.add` / `.role` / `.remove` audit entries in the same
transaction, identifiers and roles only. The `/recruiter` dashboard
shows the team panel per employer only to admin-and-above roles
(`team:manage`): members by user reference and role, an add form
(user reference plus role), per-member role change and removal. The
owner role is offered only when the actor is an owner, and an admin
gets no controls on an owner member, mirroring the server; refusals
are shown honestly (duplicate/full team and last-owner 409, unknown
user/member 404, owner-role change by a non-owner 403). Parsers drop
identity fields, copy is en/te/hi, and preview refuses every members
route with 403. Employer audit history (13.16):
`GET /api/recruiter/employers/:id/audit` refuses with 403 while the
portal flag is off, before any database touch; when enabled only a
member with `audit:read` (admin and above; recruiter, viewer and
non-member are 403 before the audit query) reads the newest 100
append-only entries scoped to that employer — employer-target rows
plus rows whose metadata carries that employerId — with
employer/recruiter actions only, so candidate consent and referral
entries never appear. The actor identifier, request identifier and
raw metadata are never returned; state fields are allowlisted
(action, fields, format, from/to, fromStage/toStage, sender, status,
teamRole, verificationStatus), so candidate and member identifiers
stored in metadata stay out of the response. The `/recruiter`
dashboard shows the history per employer only to admin-and-above
roles in en/te/hi, the parser drops identifier fields, and preview
refuses the route with 403. The applicant review is grouped as a
talent pipeline board (13.12) by stage in lifecycle order with a
count per stage; moves still use the existing pipeline route and no
stage can be skipped.
`GET /api/referrals/profile` returns the owner's own referrer
profile or `null`, with the open-request count (pending/accepted)
and `canSignal`. `PUT /api/referrals/profile/availability`
(`{available}`) turns availability on only when the identity is
verified, the company association is verified and open requests are
below the cap — otherwise 409 — while turning it off is always
allowed; no profile is a plain 404. Each update records a
`referral.availability.update` audit entry (state only) in the same
transaction. Company and identity fields are not editable through
the availability route. `POST /api/referrals/profile` claims a
company name/domain plus a work email for verification review
(14.01): only the email domain is stored, the claim starts or
returns to pending with association and availability cleared, a
verified profile cannot be re-claimed (409), and
`referral.verification.request` is audited in the same
transaction. `GET /api/admin/referrers` (`referrers:read`) is
the admin queue and `POST /api/admin/referrers/:id/verification`
(`referrers:decide`) decides verified/rejected/suspended with
the same transition rules as employer verification; the company
association (14.02) is verified only when the claimed work
email domain matches the company domain, and rejection or
suspension clears association and availability. No identity
documents are collected and no mailbox or domain-control proof
is claimed. The `/referrals` screen shows the referrer profile and claim
form, and the `/admin` screen shows both verification queues
(Batch 55).
Candidate verification (16.05) is a claims-only attestation, not
identity verification: `POST /api/account/verification`
(`verification:request`) requires both confirmations (profile
details are the candidate's own, and accurate) plus an optional
statement of at most 500 characters, and moves the claim to
`pending` from `none`, `rejected` or `withdrawn` only — a
`pending`, `verified_claim` or `suspended` claim is 409, so a
suspension cannot be cleared by re-attesting. Strict bodies reject
any identity-document field. `POST /api/account/verification/withdraw`
withdraws a pending or reviewed claim and clears the statement and
confirmations. `GET /api/admin/candidates` (`candidates:read`,
admin and above) is the review queue and
`POST /api/admin/candidates/:id/verification`
(`candidates:decide`) decides `verified_claim`/`rejected` from
pending and `suspended` from `verified_claim`; `verified_claim`
records only that the claim was reviewed — identity is not
verified, no documents are collected and no badge exists.
Submission, withdrawal and decision audit
`candidate.verification.request` / `.withdraw` / `.decision` in
the same transaction, state only. The Settings screen shows the
claim status and attestation form, the `/admin` screen shows the
queue, copy is en/te/hi, parsers drop identity fields, and preview
returns the honest `none` claim while refusing the admin queue
with 403. The attestation is included in the DSAR export and
cascades with the account on erasure.

Fraud investigations (16.08) are internal case tooling tied to a moderation
case: a moderator opens one from the queue (one active per case), adds
bounded evidence notes, records a decision outcome (`confirmed_fraud`,
`not_fraud`, `inconclusive` or `referred` — deciding requires at least one
evidence note), closes it, or reopens it (clearing the recorded outcome).
An investigation never hides a subject or decides the moderation case by
itself; that stays the moderation decision. Summary, evidence and decision
text are never shown to the reporter or subject, never copied into audit
metadata, and secret-shaped text (credentials, tokens, codes) is refused
with 400 rather than stored. Every write writes a
`moderation.investigation` audit entry in the same transaction. The /admin
UI exposes the queue, evidence and transitions in en/te/hi.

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

Admin AI usage (16.17) is a read-only registry of gateway posture from
configuration: enabled/disabled/invalid-config/not-wired state,
provider/model identifiers only when a gateway is actually configured,
credential configured boolean (name only, never values), the recorded
US$1 hard cap and zero-data-retention routing requirement, and the
in-process budget ledger when a gateway runs in the API process (null
otherwise; spend outside the process is an explicit unknown). Billing is
explicitly not configured and no charges are made. Nothing on this route
or the /admin page activates a provider or makes a paid call.

Referral requests (14.04) and approval/rejection (14.07):
`GET /api/referrals/requests` refuses 403 while the referrals flag is
off, before any database touch; when enabled it returns only requests
the signed-in account is part of, newest first, capped at 100, with
role, status, outcome, the candidate's own request message, consent
flags and timestamps. The other participant is never identified: a
candidate sees the referrer's claimed company name only, a referrer
sees no candidate name, photo or contact data, and no account
identifier is selected. The direct-only `/referrals` screen lists sent
and received requests and sends a new request using the reference a
referrer shared (there is no directory to search) through the existing
create route. It offers only the decision actions the server
transition table allows for the caller's role and the request status —
referrer accept/decline/introduce, candidate withdraw, either side
revoke with an erase confirmation — through the existing decision
route; non-participants get a plain 404.

## What is not here

No public/unauthenticated job browsing, skills aggregates or alerts.
Admin endpoints exist for moderation, audit, privacy execution and role
assignment (moderator/admin/super-admin roles, TOTP required), with the
/admin UI; resume-builder computation is deterministic and storage is
explicit-save only. See OpenAPI at `/api/docs`. The owner-scoped market routes above do not provide a public company
directory.
