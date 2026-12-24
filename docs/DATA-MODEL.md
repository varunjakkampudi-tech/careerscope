# Data model

PostgreSQL is the production database and Drizzle owns migrations. Core data
includes owner-scoped profiles/preferences, encrypted resume metadata and
processing state, provider jobs/provenance, saved jobs, searches, and explicit
application lifecycle/history records.

The revisioned candidate profile JSON can retain `resumeId` and
`resumeImportFields` when the owner explicitly accepts corrected values from a
parsed upload. The API validates the selected source against the session owner
and parsed status on every save. If a previously linked source is no longer
available, the API clears its stale source link and field list while preserving
the candidate's profile values. `resumeImportFields` records the candidate's
reported selection; it is not a server-verifiable audit record proving that a
person reviewed each field. The candidate chooses a specific parsed resume
version and the fields to update. The revision-guarded profile save rejects
stale revisions, so a conflicting change must be reloaded before applying the
sync. This is a one-time, candidate-controlled update, not continuous
synchronization after later resume or profile edits.

Candidate application records are stored in `saved_leads`. The optional
`application_evidence` JSON value records a candidate's own method, reported
timestamp, confirmation, source and confidence; it is not an employer/ATS
receipt. Status and evidence changes are recorded in `lead_history` under the
same owner and revision. Evidence is append-preserved across archive/restore
actions rather than treated as proof or deleted by those organizational
changes. New application lifecycle changes require a candidate-entered report;
legacy status records without evidence remain readable. The optional `withdrawal` JSON value on
`saved_leads` (and its snapshot in `lead_history`) records the
candidate-reported reason category and note for a withdrawn application; a
check constraint keeps it null for every other status, and recording it
never contacts the employer.

Fraud investigations (16.08) live in `fraud_investigations`, tied to a
`moderation_cases` row (cascade with the case; opener/decider references
null out on account erasure so the record survives anonymised), with
append-only bounded notes in `fraud_investigation_evidence`. A partial
unique index allows one active (open/in-progress) investigation per case,
and check constraints keep outcome/decided/closed timestamps consistent
with status. Evidence text is internal work product: it is not part of a
reporter's data export, and secret-shaped text is refused before insert.
Candidate-approved status proposals (12.16) live in
`lead_status_proposals`, owner-scoped through the composite lead foreign
key and cascading with the lead (erasure deletes leads explicitly, and the
proposal classification is included in the owner's export). Only the
classification is stored — proposed status, confidence, matched signal
ids, a SHA-256 of the normalised pasted text and its length — never the
pasted text. `base_revision` pins the lead revision the proposal was made
against; approval writes a `lead_history` row whose `status_source` is
`candidate-approved-from-pasted-text` (null for manual edits).

The candidate's own skill study plan (15.11) lives in `skill_study_plans`:
one row per skill the candidate chose (unique per owner, case-insensitive),
with their reported status (`planned`/`learning`/`done`), optional target
date and optional note, capped at 50 entries per owner in the insert
itself. No learning-path content, course or resource is generated or
stored — the rows are the candidate's own record against the
missing-skill summary. Rows cascade with the account, are deleted
explicitly on DSAR erasure, and are included in the owner's data export.

The candidate's networking contacts (Batch 129) live in
`network_contacts`: one row per person the candidate recorded themselves
(unique per owner on name+company, case-insensitive), with relationship,
optional company/role/email/https profile link, last-contacted and
next-follow-up dates and the candidate's own note, capped at 200 entries
per owner in the insert itself. CareerScope never discovers, scrapes,
messages or verifies these people and never shares contacts. Rows cascade
with the account, are deleted explicitly on DSAR erasure, and are included
in the owner's data export.

OTP authentication uses `email_otp_challenges` with a unique HMAC-derived email
key, HMAC code digest, expiry, attempt count and consumed timestamp. It does not
store the OTP or raw email in the challenge row. New-account acceptance is
versioned in `account_acceptances`; optional marketing consent changes are an
append-only sequence in that same table. These records contain owner
references and consent timestamps and must follow account deletion/retention
policy once that policy has been approved. `users.email_verified_at` is nullable
and set only in the same transaction that successfully consumes an OTP. Password
login and local/protected-staging test-account selection do not establish it.
The signal applies to the account email, and the email-change flow verifies both
current and proposed addresses before updating it. A pending email change stores
the normalized proposed address as ordinary text in
`email_change_requests.new_email` so it can be applied after verification; the
row also stores address/code HMACs, challenge metadata and expiry, never either
OTP. Challenge expiry makes a request unusable; the existing weekly host-native
retention job deletes rows whose `expires_at` has passed and preserves unexpired
requests. If that timer runs as configured, an abandoned address is removed by
the next weekly sweep after its five-minute challenge expiry. Live timer
operation and the legal retention policy remain unverified.

The active Drizzle journal contains seven migrations. `0000_initial_schema.sql`
establishes the baseline, including the OTP/session/consent/email-change and
application-evidence tables. `0001_recovery_email_and_intents.sql` adds recovery
email fields and recovery OTP intents; `0002_admin_role_and_totp.sql` adds the
admin role and TOTP fields and constraints; `0003_support_cases.sql` adds the
support-case table; `0004_profile_photos.sql` adds one bounded WebP image per
owner, with account deletion cascading to that image; `0005_resume_versions.sql`
adds target-role labels and owner-scoped version series, backfilling existing
uploads as independent first versions. `0006_resume_version_group_counters.sql`
adds persistent per-series counters and backfills their next number. Migration numbers 0020–0026
refer to an earlier branch and are not present in the active journal. Applied
migration files are immutable;
schema changes must use the next migration generated by Drizzle. The schema does
not itself constitute legal approval.

### Verification claims and profile visibility

Items 3.14/3.15 reuse the revisioned candidate profile JSON document instead
of a new table or migration: claims are a bounded (20), owner-scoped list with
no cross-owner query, and visibility is a single setting, so a separate table
would not change access semantics. `verificationClaims` entries carry type,
issuer, reference/link, date, server-set status `claimed-unverified`, and
timestamps. `privacy.visibility` only ever stores `private`. Dedicated
endpoints are the sole writers after profile creation; a profile form save
preserves the stored values so a stale snapshot cannot overwrite them. Reads
normalize defensively: malformed claims are dropped, any stored status is
forced back to `claimed-unverified`, and any non-private visibility is coerced
to `private`. Legacy rows without these keys read as no claims and private;
no backfill is performed. If real verification or recruiter visibility is
approved later, that is the point to introduce dedicated tables, an evidence
policy and a consent model — see
[VERIFICATION-AND-VISIBILITY-DECISION.md](requirements/VERIFICATION-AND-VISIBILITY-DECISION.md).

### Profile photos

`profile_photos` stores one normalized WebP image per owner in PostgreSQL,
bounded to 512 KiB. The authenticated owner can replace or remove it; reads are
session-only, owner-scoped, and never exposed through recruiter first-pass views
or a public URL. Uploads accept JPEG, PNG, or WebP, are decoded and resized to
at most 512×512, and are re-encoded without source metadata. Deleting the user
cascades to the photo row. Retention of a photo while an account exists follows
the account deletion policy, which is still pending.

### Resume tables

`resume_uploads` has one row per upload attempt: `owner_id`, a client
`idempotency_key` (unique per owner), the storage `bucket`, the `sha256` of the
file, `bytes` (1 byte to 5 MiB), `content_type` (PDF or DOCX only), nullable
`target_role`, a `version_group_id` shared only by the candidate's versions of
that role, a per-series `version_number`, nullable `object_version` and
`command_id`, `status` and timestamps. A new version must match the series role
and can be created only when no upload is active and at least one version in
the series has parsed successfully. Rejected and cancelled versions do not
prevent continuation from the latest parsed version. The separate
`resume_version_groups` row retains the next number after an upload is deleted,
so version numbers are monotonic and never reused. The file itself is
encrypted in private file storage, not in the database. `status` is one of:

| Status       | Meaning                                                                         | `object_version` / `command_id` |
| ------------ | ------------------------------------------------------------------------------- | ------------------------------- |
| `uploading`  | Reserved; the object may or may not be stored yet. Cancellable.                 | both null                       |
| `queued`     | Object stored and read back; a `resume.parse` outbox command exists.            | both set                        |
| `cancelling` | Cancel started; the storage marker is not yet confirmed. Cancel can be retried. | both null                       |
| `cancelled`  | Cancel finished; a storage marker blocks any late publish. Terminal.            | both null                       |

A check constraint enforces the pairing. `queued` is reached only from
`uploading`, together with the outbox insert, in one transaction. A queued upload
is not cancellable. `resume_results` holds the parse outcome (`parsed` with a
bounded JSON object, or `rejected` with `invalid_document` or
`processing_failed`), keyed by `upload_id` with a unique `command_id`; it is
written only while the upload is `queued`. The status shown to the candidate is
the result status when a result exists, otherwise the upload status, so the
visible values are `uploading`, `queued`, `cancelling`, `cancelled`, `parsed` and
`rejected`. Deleting a settled resume removes the stored object, then the result
and upload rows.

Storage budgets are checked under a lock when an upload is first reserved: at
most 50 uploads and 100 MiB per owner, and 1000 uploads and 1 GiB overall,
counting every row including cancelled ones. Exceeding a budget is reported as
HTTP 507.

Ownership is derived from the authenticated server session, never from a
client-supplied owner identifier. Transactional outbox rows publish work to
isolated Redis queues; workers are idempotent and fenced. Retention and
deletion behavior is documented in [PRIVACY.md](PRIVACY.md).

### Notification tables

`notification_events` is the unified notification spine: one row per
notification of any kind, with fixed-template copy selected by `kind`,
`template` and the owner's stored `locale`, an identifiers-only `payload`, a
per-owner `dedupe_key`, and feed `read_at`/`retired_at` state.
`notification_deliveries` holds one row per event and channel (`in_app`,
`email`; `web_push` is schema-only) with claim/retry state, including `held`
and `digested` for daily-digest email. `notification_dead_letters` records
exhausted deliveries. `notification_preferences` holds per-kind in-app/email
switches, locale, time zone, quiet hours, digest mode/time and the job-match
threshold; a missing row means the launch defaults. Migration
`0009_notification_spine.sql` backfilled the legacy `in_app_notifications`
interview reminders into events and dropped that table. Contracts and
producers are in [DOMAIN-EVENTS](architecture/DOMAIN-EVENTS.md) section 3.

## Migration integrity, outbox and sensitive fields

`migrations/0000_initial_schema.sql` is the single baseline. The integration
test `tests/integration/migrations.integration.test.ts` applies it to a fresh
database and checks every table, column type, nullability, index, foreign key
and check constraint against `packages/core/src/schema.ts`, that Drizzle
generates no diff against the snapshot, that `drizzle-kit check` passes, and
that the journal, SQL files and snapshots agree. Commands are written to
`outbox_events` in the same transaction as the run they start; delivery and
recovery guarantees are in [OUTBOX](architecture/OUTBOX.md). Every sensitive
column, its protection and its retention is listed in
[DATA-CLASSIFICATION](security/DATA-CLASSIFICATION.md).
