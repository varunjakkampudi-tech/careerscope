# Private test access

The application offers two configured test identities through the account
selector only in the explicitly configured non-production test boundary. Their
identifiers and roles are defined once in `packages/core/src/test-users.ts`.
These are test identities, not verified email addresses. Password-based account
registration is unavailable in every runtime. Production sign-in uses the
application-managed email identity and opaque server-side session described
below; no OAuth or hosted identity provider is used.

Test access is disabled unless `TEST_ACCESS_MODE=local` is set explicitly; it is
never a default. Local mode admits only a loopback peer, refuses any request that
carries a forwarded or relay header (for example `X-Forwarded-For`) and refuses a
`Host` header that is not loopback. It is also refused with a public origin or
production runtime. Public origins default to disabled test access. Hosted testing requires all of:

- explicit `DEPLOYMENT_ENVIRONMENT=staging`, HTTPS and `TEST_ACCESS_MODE=proxy`;
- a shared staging password enforced by Caddy's `basic_auth`;
- `CAREERSCOPE_STAGING_USER` and a bcrypt
  `CAREERSCOPE_STAGING_PASSWORD_HASH`, supplied privately by the operator;
- a random 32-byte hexadecimal `CAREERSCOPE_STAGING_PROXY_KEY`, shared only
  by Caddy and the API (`TEST_PROXY_SECRET`).

Caddy replaces the private assertion header after checking the staging
password and removes the Authorization header before proxying. The API checks
the assertion using constant-time digest comparison and accepts it only from
a loopback proxy peer. Database, queue and API ports remain private. The health
endpoint checks PostgreSQL and the shared Redis limiter before reporting ready;
it returns only `{ "status": "ok" }` (no version) and does not require the
staging password. A failed critical dependency returns a safe 503.

Generate the password hash interactively using Caddy's password-hashing tool;
do not put plaintext passwords in command arguments, examples, source or logs.
Store the hash and assertion in the protected host environment. The repository
does not supply a default staging password or deploy this configuration.

Selecting a test identity or verifying an existing account's email creates a
random opaque session family. PostgreSQL stores only SHA-256 token digests. The
access cookie is HttpOnly, SameSite=Strict, Secure on HTTPS, scoped to `/api`,
and valid for 15 minutes. The separate HttpOnly refresh cookie is scoped to
`/api/session`, valid for 30 days absolute, and is never exposed to browser
JavaScript. Each successful refresh atomically consumes the current refresh
token, rotates both credentials and preserves the family's original absolute
expiry. Reuse of a consumed token revokes the entire family. Refresh also
requires an exact Origin match; normal mutations continue to require Origin and
CSRF validation.

The account security surface lists active sessions using bounded categorical
browser/platform labels rather than storing raw User-Agent strings. Owners can
revoke one of their own device sessions or all other sessions. A revoked or
expired family cannot refresh. Password change revokes all sessions. Account
switching revokes the previous session family while its access cookie is still valid, and
clears private client caches. The refresh cookie is path-scoped to `/api/session`, so the
sign-in routes never receive it. Once the access cookie has expired, the server cannot see the
old refresh-token family from a sign-in request. The web client therefore calls
`POST /api/session/logout` (which does receive the refresh cookie) before each sign-in, and that
revokes the family. A client that signs in without making that call keeps the old family until
it expires or is revoked.
Owner IDs always come from the authenticated server session. Expired session
families are removed on a later successful session establishment, and by the
retention job (`scripts/jobs/enforce-search-retention.ts`), which deletes sessions past
`expires_at` (their refresh-token digests go with them) when the host timer runs it. The
timer is installed on the host, not by the repository's tests, so whether it is running is
not verified here.

The forward session migration preserves existing opaque sessions only until
their original `expires_at`; it does not extend legacy lifetime, infer a device
or start timestamp, or create a refresh token that the browser never received.
Such a legacy session requires a fresh sign-in after its existing expiry.

The admin test identity has its own workspace; it does not grant unrestricted
database access or implement an admin control plane. Conflicting pre-existing
account identities are refused instead of overwritten.

Password-account internals and their regression tests remain for compatibility
with existing stored accounts. The executable API always selects the explicit
test-access configuration, disables registration and refuses password changes.
This temporary testing arrangement is not public production authentication.

## Production prohibition

`DEPLOYMENT_ENVIRONMENT` accepts only `development`, `staging` or `production`.
If absent, a production Node runtime defaults to production; otherwise it defaults
to development. Unknown or empty values fail startup. Production permits only
disabled test access, even with a valid proxy assertion and loopback origin.
Staging never defaults to local selection. A production-built staging deployment
can explicitly select staging while retaining `NODE_ENV=production`; this is not
permission to activate test access in production.

The production Compose API pins deployment environment to production and test
access to disabled, independent of the operator's env file. It no longer consumes
the staging assertion for API login. Existing proxy password protection is not
removed. A separately reviewed private staging configuration must supply the
explicit staging environment and the existing password/assertion safeguards.
No hosted configuration or deployment was changed by this code update.

## Email one-time-code sign-in

When `EMAIL_OTP_ENABLED=true`, the unauthenticated sign-in page requests and
verifies a six-digit code through `POST /api/otp/request` and
`POST /api/otp/verify`. The API uses the existing PostgreSQL user identity and
opaque session table; successful verification marks the email verified and
creates a session only for an existing user. Requesting or verifying a code never
creates an account. Known and unknown valid addresses use the same request
response and delivery path; rate limits are shared through Redis by address and
source IP. Email-specific throttling also returns the generic accepted response.

Challenges store a domain-separated HMAC of the normalized address, an OTP HMAC,
attempt count and expiry only. Codes expire after five minutes, are single-use,
and are limited to five verification attempts. Redis failure is fail-closed.
Resend calls use a fixed HTTPS endpoint, short timeout, one bounded retry with a
stable idempotency key and sanitized errors. Email HTML and text contain no
marketing links or externally hosted images. Resend domain-level open/click
tracking cannot be disabled by the send-email payload; an owner/operator must
verify both settings are disabled on the configured sender domain before any
real authentication email is sent.

An authenticated owner can request an email change through
`POST /api/account/email-change/request`; the API derives ownership from the
server-side session and requires the normal Origin/CSRF checks. A five-minute
challenge is bound to both the current verified address and the normalized new
address. Separate, address-bound codes are sent to both addresses; the current
address's message also serves as notice that a change was requested. The email
is not updated until both codes are verified. The `email_change_requests` row
persists the normalized proposed address in `new_email` as ordinary PostgreSQL
text so it can be applied after both verifications. It also stores the current
address HMAC, challenge IDs and code HMACs, attempt counts, verification times,
and expiry; it does not store either OTP. There is at most one pending row per
owner. Replacement, cancellation, successful completion, conflict, exhausted
attempts, or an expiry observed during verification deletes the row. Expiry is
enforced after five minutes. The existing weekly host-native retention job also
deletes requests whose `expires_at` has passed and preserves unexpired requests.
If that job runs as configured, an abandoned address is removed by the next
weekly sweep after expiry; live host-timer operation has not been verified. A
target address already owned by
another account returns a generic conflict and does not change the account. A
failed delivery cancels the pending request; the owner must request a fresh one.
The pending address is personal data and is subject to the still-unapproved
legal retention/deletion policy; do not describe it as HMAC-only or claim it is
erased exactly at challenge expiry.
This is local implementation and synthetic-provider test evidence only; it is
not live delivery, domain verification, or independent security approval.

Set these server-only values in an approved environment: `EMAIL_OTP_ENABLED`,
`EMAIL_OTP_HMAC_SECRET` (at least 64 even-length hex characters, or at least 43
base64/base64url characters, decoding to at least 32 bytes. Startup rejects
fewer than two character classes, short repeating periods, and arithmetic
byte sequences. This heuristic does not prove randomness; generate with a
CSPRNG.),
`RESEND_API_KEY`, and `RESEND_FROM_EMAIL` (the approved sender). The legal
policy values are `LEGAL_TERMS_VERSION`, `LEGAL_TERMS_URL`, `LEGAL_PRIVACY_VERSION`,
`LEGAL_PRIVACY_URL` and `LEGAL_MARKETING_VERSION`; registration and test access are
controlled by `REGISTRATION_ENABLED` and `TEST_ACCESS_MODE`. Production startup
fails closed unless OTP is enabled and its HMAC and provider configuration are
present. `npm run setup:local` creates only synthetic loopback service settings;
optional provider values belong in an approved environment. Do not copy or print
real `.env` values, send a live test email, or apply migrations to a shared
database as part of local development.

The application uses Resend as its only email provider. A second provider was removed
from scope by owner decision, so no fallback code, credentials or configuration exist. A Resend API success is acceptance by the API, not proof
of inbox delivery. Domain verification, tracking settings, real-delivery smoke,
production secret configuration, and hosted migration/health validation remain
unverified until performed by an authorized operator.

## Registration and legal acceptance status

OTP registration is implemented as a guarded capability, but it remains
unavailable unless the operator explicitly enables `REGISTRATION_ENABLED` and
configures versioned Terms and privacy notice URLs. Startup requires HTTPS URLs,
email OTP, and non-empty versions; the API exposes the configured links and only
creates an account after the matching signup OTP is verified. Required Terms and
privacy acceptance records, optional marketing consent, and the initial session
are persisted in the same PostgreSQL transaction that consumes the OTP. A
concurrent request that loses the unique-email race is treated as an existing
identity and cannot rewrite its consent history. Marketing changes are append-only
and ordered by a database sequence; withdrawal is not silently inferred from
account deletion or an email-provider event.

The legal documents in `docs/legal/` remain drafts (internal review complete; not licensed-counsel approved), not approved or
effective policy text. They must not be published or configured as acceptance
versions. The OTP signup capability remains disabled by default. Do not set
`REGISTRATION_ENABLED=true` until the owner self-approves (B-03; licensed counsel optional, not a gate)
effective versioned text, its public HTTPS URLs, the marketing language if used,
retention/deletion terms, and the production release decision. The code cannot
establish that legal content is approved merely because an operator has
configured a version and URL. No real provider delivery, legal acceptance, or
production behavior was exercised by local tests. Email sending to opted-in users
is not implemented; the marketing preference is only a recorded preference.

## Unauthorized access protection (owner item 2.11)

The owner checklist names this item without item-level acceptance criteria.
The criteria below are derived from the behavior the repository already
implements and tests; they are the engineering acceptance scope for 2.11
until the owner replaces them. Owner confirmation of this scope is still
outstanding, so the item stays partial in the traceability inventory even
where every criterion has a passing test.

| #   | Criterion                                                                                                                                                                                                                                                                                                                                          | Evidence                                                                                                                                          |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Sign-in is email-OTP only in production configuration: no password login, no OAuth, and requesting or verifying a code never creates an account.                                                                                                                                                                                                   | `apps/api/src/email-otp.integration.test.ts`; retired password route refused in `apps/api/src/rate-limit.test.ts`                                 |
| 2   | Codes are six digits, expire after five minutes, are single-use, and allow at most five verification attempts; request and verify are rate-limited.                                                                                                                                                                                                | `apps/api/src/otp-limits.test.ts`, `packages/core/src/email-otp-challenges.clock.test.ts`, `packages/core/src/otp-challenges.integration.test.ts` |
| 3   | Enumeration prevention: known and unknown addresses get the same OTP and recovery responses; a rejected code is one generic 401; admin second-factor failure is indistinguishable from a wrong email code.                                                                                                                                         | `apps/api/src/email-otp.integration.test.ts`, `apps/api/src/recovery.integration.test.ts`, `apps/api/src/admin-second-factor.integration.test.ts` |
| 4   | Every route except health, session read, the public OTP/recovery routes, refresh and logout requires a live server-side session; anonymous, malformed-cookie and unknown/expired/revoked-token callers get the same 401 `AUTHENTICATION_REQUIRED` envelope, before any handler or (for a missing/malformed cookie) any database access.            | `apps/api/src/unauthorized-access.test.ts` (representative profile, leads, resumes, notifications, market, export, account and search routes)     |
| 5   | Mutations additionally require an exact `Origin` match (403 `Origin denied`, checked before authentication) and, once authenticated, a valid CSRF token (403 `CSRF check failed`).                                                                                                                                                                 | `apps/api/src/unauthorized-access.test.ts`                                                                                                        |
| 6   | Owner identity comes only from the server session, never from request input; another account's session id is indistinguishable from an unknown id (404).                                                                                                                                                                                           | `apps/api/src/session-lookup.test.ts`                                                                                                             |
| 7   | Sessions are opaque, hashed at rest, short-lived for access, rotated on refresh, and revocable per device or all-others; refresh-token reuse revokes the family.                                                                                                                                                                                   | `apps/api/src/session-lookup.test.ts`, `apps/api/src/session-logout.integration.test.ts`, `apps/api/src/email-otp.integration.test.ts`            |
| 8   | A sign-in from a new device sends a code-free alert to the account address; recovery use and recovery-address changes also send notices. No threshold step-up exists because every sign-in already requires an email code.                                                                                                                         | `apps/api/src/new-device-alert.integration.test.ts`, `packages/core/src/email-otp-delivery.test.ts`                                               |
| 9   | Abuse controls fail closed: an unavailable shared rate limiter yields a sanitized 503, never an unthrottled request, and error bodies carry only `code`, `message` and `requestId` (plus field paths for validation).                                                                                                                              | `apps/api/src/rate-limit.test.ts`, `apps/api/src/error-handler.test.ts`                                                                           |
| 10  | Anonymous responses reveal nothing extra: session read returns no CSRF token, owner digest, email or legal documents, registration reports disabled, and an unmatched route answers 401 like any protected route.                                                                                                                                  | `apps/api/src/unauthorized-access.test.ts`                                                                                                        |
| 11  | An account that owes a terms/privacy re-acceptance can read and sign out, and privacy-rights or exposure-reducing mutations stay open (privacy-request filing/withdrawal, consent withdrawal, session revocation, recovery-address removal, authenticator enrolment); every other mutation, including granting a consent, is 403 until it accepts. | `apps/api/src/legal-acceptance.integration.test.ts`, `apps/api/src/legal-gate-exemptions.test.ts`                                                 |

401 means "no live session" and 403 means "session or origin present but
this action is not permitted" (origin, CSRF, private test access, or owed
legal acceptance). Neither response distinguishes unknown, expired and
revoked credentials.

## Authentication UI states (owner item 2.12)

The sign-in surface (`apps/web/src/components/account-form.tsx`,
`recovery-sign-in.tsx`, `legal-acceptance.tsx`) covers these states in
English, Telugu and Hindi; error text is localized by HTTP status through
`localizedAuthErrorMessage` / `localizedApiErrorMessage` in
`apps/web/src/lib/locale.ts`, never the API client's English message:

- sign-in email entry, and sign-up entry (date of birth, terms acceptance,
  privacy acknowledgement, optional marketing consent) only when the server
  reports registration enabled with legal documents;
- code entry with focus moved to the code field, five-minute expiry help,
  resend countdown, and use-a-different-email;
- pending (sending/verifying) and disabled-while-pending controls;
- invalid or expired code (401), rate-limited (429), unavailable sign-in
  (404/503) and generic failure copy, with the code field cleared after a
  rejected code;
- expired-session notice, sign-in-unavailable state, and the private
  test-account selector in its configured boundary only;
- lost-email recovery request (generic response), recovery code entry,
  invalid-code handling, in-place resend after the same 60-second
  cooldown the API applies, use-a-different-email without leaving the
  form, and back-to-sign-in;
- blocking terms/privacy re-acceptance dialog for a signed-in account that
  owes acceptance (accept the terms, acknowledge the privacy notice).

Browser evidence for the OTP and recovery journeys is in
`scripts/tests/check-ui.ts`; copy parity and the status-to-message mapping
are asserted in `apps/web/src/lib/locale.test.ts`. Telugu and Hindi wording
is AI-reviewed only: native-speaker review remains outstanding (owner items
2.06 and 2.10), and owner acceptance of the complete authentication UI
remains open, so 2.12 stays partial.
