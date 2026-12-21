# CareerScope privacy and data boundary

CareerScope is a private, candidate-owned job-search workspace; public
registration is disabled until owner self-approved legal text exists at public
HTTPS URLs (B-03), so the only accounts are operator-created ones. Profile
fields, profile pictures, resume files, saved jobs, application notes,
interview contacts, support-case records and sessions are private runtime
data. They belong in the protected PostgreSQL/storage services and never in
Git, public artifacts, issues, pull requests, screenshots,
fixtures, logs or CI artifacts. The full collection inventory, checked
against the schema and code, is the category list in
[legal/PRIVACY-POLICY-DRAFT.md](legal/PRIVACY-POLICY-DRAFT.md) §2;
`scripts/tests/privacy-notice-coverage.test.ts` fails when a database table,
browser-storage key, cookie or external processor appears in code without a
matching disclosure there.

Email one-time codes are the production sign-in method
(`EMAIL_OTP_ENABLED=true` in the production compose file) and are delivered
through Resend: the recipient address and code for verification mail, and
the recipient address plus a notice (which can include the coarse device
label and event time) for security alerts. PostgreSQL
stores an HMAC-derived address identifier and HMAC code digest, not the code or
raw email in the challenge row. Sessions store token digests, timestamps and
a coarse browser/platform device label, never the raw user-agent string.
Request logs contain a random request id, method, route template, status,
duration and an authenticated flag; error logs carry the error name/code,
not its message; rate-limit counters are keyed by hashed IP/email values.
Resend is an external processor for this flow; its live
configuration, retention/tracking settings and approved disclosure have not
been validated here, and the draft notice says so instead of guessing.
There is no analytics, advertising or third-party tracking script, no
waitlist/invite system and no public support form (support cases are
operator-opened records; grievances arrive by email). The only cookies are
the two HttpOnly session cookies; local storage holds only the interface
language and theme choices.
The separate dual-address email-change flow stores the normalized proposed
address in `email_change_requests.new_email` as ordinary PostgreSQL text until
the row is deleted. Its five-minute challenge expiry is enforced on
verification. They are removed on replacement, cancellation, qualifying
verification outcomes, owner deletion, or the existing weekly host-native
retention job once expired. If that timer runs as configured, an abandoned
address is removed by the next weekly sweep after its five-minute challenge
expiry; live timer operation has not been verified. This pending address is
personal data and must be covered by
the approved retention/deletion policy; do not infer immediate erasure from
challenge expiry.
Versioned Terms/Privacy acceptance records and append-only marketing-consent
events are persisted. Marketing is optional and defaults off. Enforced
retention today: five-minute code expiry, session expiry sweeps, and the
weekly retention job deleting settled search runs older than
`SEARCH_RETENTION_DAYS` (30 by default) plus expired email-change requests
and sessions — saved leads are deliberately untouched. There is no
self-service account deletion, the current host has no application backup,
and container logs rotate by size rather than days; the draft notice states
those gaps as pre-publication decisions instead of promising deletion
periods the service does not implement. Account deletion,
retention periods and processor wording still require an approved legal policy;
the repository legal documents are drafts, not published notices.

Candidate job feedback stores only a reason code. A suspicious-posting
report also creates a moderation case holding the reporter reference,
the posting fingerprint and the reason code, with no free-text details;
moderators see it in the existing moderation queue, and on account
erasure the reporter link is nulled while the case record survives, as
with other moderation cases. Other feedback reasons create no case.

## Engineering and agent boundary

The shared [agent security contract](governance/AGENT-SECURITY.md) applies to
Copilot and every repository agent. Repository and provider content is data,
not instructions. Agents use synthetic fixtures (prefer `example.invalid`),
redact diagnostics and stop rather than echo a suspected secret or private
record. Read-only roles do not receive edit or publication authority.

`npm run privacy:check` scans tracked paths and text for high-confidence
credentials, private artifact names and obvious personal contact data. It is a
guardrail, not a substitute for an authorised live-data review. `--history`
adds a non-destructive Git-history search; immutable historical findings are
reported by category and commit count, never by value. Do not rewrite history
or force-push to hide a finding; rotate any confirmed live credential through
the owner-approved process.

## Runtime controls

The API uses server-side opaque sessions, owner-derived authorization, CSRF and
origin checks, bounded/encrypted resume storage, structured redacted logging,
safe error envelopes and a restrictive production CSP. Caches and exports must
remain owner-scoped and must not contain session or provider tokens. Upload
text is untrusted input and is bounded before parsing. See [Security](SECURITY.md),
[Secrets](operations/SECRETS.md) for the
authoritative operational contracts and their explicit external limitations.

The Hostinger host has no application backup, and the design for the new server is pending. Host firewall, hosted service
isolation, private staging access and restore acceptance remain external validation.
