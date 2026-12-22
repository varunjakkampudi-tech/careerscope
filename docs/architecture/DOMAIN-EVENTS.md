# Domain event contracts

This document lists every event or message kind the code can emit today: its payload, producer,
consumers and delivery guarantee. It describes current behaviour only. A kind that is declared but has
no producer is listed as such so nobody assumes it works.

`scripts/tests/domain-events-doc.test.ts` reads the source and fails if a kind below is missing from
the table of its section (a mention in prose does not count), and if a payload field the code emits is
missing from, or stale in, the field table of section 7. When you add a command type, run event type, notification kind or template, SSE event name
or sign-in email purpose, add it here in the same change.

For the transactional outbox model and queue guarantees behind section 1, see
[OUTBOX](OUTBOX.md).

Common rules:

- Every message is owner-scoped. `ownerId` is carried in the message or the row and every consumer
  checks it against the stored record, never trusting the queue body alone.
- Payloads carry identifiers, never free text from the user (no job titles, notes, contacts or
  resume text).
- There are three separate mechanisms: durable commands (outbox plus queue), run events (a
  per-search progress log) and notification events (the unified spine of section 3, which also
  backs the in-app feed). They do not share tables.

## 1. Durable commands (command outbox)

Producers insert a row in `outbox_events` in the same transaction as the state change. The publisher
(`apps/workers/search/src/publisher.ts`) reads unpublished rows, sends each to a Redis queue and then
marks it published (`publishPending` in `packages/core/src/dispatch.ts`).

Envelope (`commandSchema` in `packages/core/src/commands.ts`, strict, `version` is always 1):

| Field           | Type           | Meaning                                            |
| --------------- | -------------- | -------------------------------------------------- |
| `id`            | uuid           | Command id and `command_executions` key            |
| `type`          | enum           | One of the kinds below                             |
| `version`       | literal 1      | Schema version                                     |
| `aggregateId`   | uuid           | The search run or resume upload the command is for |
| `ownerId`       | uuid           | Owning user                                        |
| `occurredAt`    | ISO datetime   | Creation time                                      |
| `correlationId` | uuid           | Equals `aggregateId` for current producers         |
| `causationId`   | uuid, optional | Not set by any current producer                    |

Delivery guarantee for all commands: at least once. A crash between send and "mark published"
repeats the send. Consumers are made safe by a lease and fence in `command_executions`: a consumer
claims the command (60 second lease, renewed every 15 seconds), only the holder of the current fence
can settle it, and settling is a single transaction. A duplicate message is a no-op (`duplicate` or
`busy`). After five attempts the command is failed and the queue message is dead-lettered; the
publisher reconciles dead letters by failing the stored command (`reconcileDeadLetter`).

| Kind                  | Status        | Payload (beyond the envelope)                                                             | Producer                                                                                                                  | Consumers                                                                                               |
| --------------------- | ------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `search.collect`      | Emitted       | None. The run's request is read from `search_runs` by `aggregateId`.                      | `Database.createSearch` (`packages/core/src/database.ts`), called by `POST /api/searches` and the scheduled discovery job | Search worker `apps/workers/search/src/main.ts` (queue `careerscope-search`, BullMQ or local transport) |
| `search.recompute`    | Emitted       | None. The owner's latest successfully parsed resume and saved runs are read by `ownerId`. | `ResumeUploadRepository.settleParse` on parse success and `Database.completeCollection` on stale collection settlement    | Search worker `apps/workers/search/src/main.ts` (queue `careerscope-search`, BullMQ or local transport) |
| `resume.parse`        | Emitted       | None. The upload is read from `resume_uploads` by `aggregateId`.                          | `ResumeUploadRepository.queueStoredUpload` in `packages/core/src/resumes.ts`, called by `POST /api/resumes`               | Files worker `apps/workers/search/src/files.ts` (queue `careerscope-files`)                             |
| `job.rank`            | Declared only | Not defined                                                                               | No producer                                                                                                               | No consumer                                                                                             |
| `company.enrich`      | Declared only | Not defined                                                                               | No producer                                                                                                               | No consumer                                                                                             |
| `email.process`       | Declared only | Not defined                                                                               | No producer                                                                                                               | No consumer                                                                                             |
| `export.generate`     | Declared only | Not defined                                                                               | No producer (exports are generated synchronously in the API)                                                              | No consumer                                                                                             |
| `application.prepare` | Declared only | Not defined                                                                               | No producer                                                                                                               | No consumer                                                                                             |

`publishPending` only routes `search.collect`, `search.recompute` and `resume.parse`; a record of any other type is not
published. A declared-only kind needs a producer, a queue route, a handler and a row here before use.

## 2. Run events (search progress log)

Rows in `run_events` (`id`, `runId`, `ownerId`, `type`, `detail`, `createdAt`, `sequence`).
`sequence` is a `bigserial` that orders the events of a run. There is no free-form payload: the
event is its type plus the run it belongs to, and `detail` (migration 0018, bounded to 512 bytes)
carries only the validated per-source progress object (8.06) on source events — null otherwise,
including legacy rows, which read as unknown. The event is written in the same transaction as the
run status change.

Delivery guarantee: the log is the source of truth and is read, not pushed. The API serves it as a
Server-Sent Events stream (section 5) and as a list, both resumable from a `sequence` cursor, so a
client that misses an event reads it later. Events are exactly once per state transition because the
status update and the insert commit together and a transition only applies from `queued` or
`running`. Retention deletes events with their run (`scripts/jobs/enforce-search-retention.ts`).

| Event type              | Written when                                                                                                                                                          | Producer (`packages/core/src/database.ts`) | Consumers                                                  |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------- |
| `SearchQueued`          | A search run and its `search.collect` command are created                                                                                                             | `createSearch`                             | `GET /api/searches/:id/events` and the run detail timeline |
| `SearchStarted`         | A worker claims the command and the run moves to `running`                                                                                                            | `startSearch`                              | Same                                                       |
| `SearchSourceStarted`   | One source starts running; `detail` is `{source, state: started}`                                                                                                     | `recordSourceStarted`                      | Same                                                       |
| `SearchSourceCompleted` | One source finishes and its jobs are persisted while the run is still running (incremental results); `detail` carries `{source, state, accepted, limited, errorCode}` | `appendPartialCollection`                  | Same                                                       |
| `SearchCompleted`       | The run settles with every source accepted                                                                                                                            | `settle` (via `completeCollection`)        | Same; also ends the SSE stream                             |
| `SearchPartial`         | The run settles with some sources failed or limited                                                                                                                   | `settle` (via `completeCollection`)        | Same; also ends the SSE stream                             |
| `SearchFailed`          | The run settles as failed, or its command exhausts its retries                                                                                                        | `settle` (via `fail`)                      | Same; also ends the SSE stream                             |
| `SearchCancelled`       | The owner cancels a queued or running run                                                                                                                             | `cancelSearch`                             | Same; also ends the SSE stream                             |

## 3. Notification events (unified spine)

Every notification, whatever its kind or channel, is one `notification_events` row plus one
`notification_deliveries` row per selected channel. Producers call `enqueueNotification`
(`packages/core/src/notifications.ts`), which serializes on the per-owner advisory lock, resolves
channels, locale, quiet hours and digest holding from `notification_preferences` (defaults when no
row exists: in-app on, email opt-in per kind, quiet hours off, immediate, English, Asia/Kolkata),
and writes the event and deliveries atomically through `NotificationOutbox.enqueue`
(`packages/core/src/notification-delivery.ts`). A repeated per-owner `dedupe_key` returns the
existing event instead of notifying again. The in-app feed (`GET /api/notifications`) reads events
that have an `in_app` delivery; read and retired state live on the event row. Email deliveries are
drained by the API process, which alone holds the Resend key; the publisher worker generates
events. `deliverNext` claims one due delivery with `FOR UPDATE SKIP LOCKED` and a two minute
lease, sends it through the registered transport and records the result. The claim increments
`attempts`, and settlement is fenced on that attempt, so a worker whose lease lapsed cannot
overwrite the worker that reclaimed the delivery. Before claiming, each candidate is revalidated
against the owner's current preferences, marketing consent, suspension state and retirement:
revoked or retired deliveries are suppressed, and current quiet-hours or daily-digest settings
defer or hold email without consuming an attempt. Held digest items are revalidated the same way
at release, and only eligible items are summarized. Only channels with a registered transport are
claimed, so a deployment without an email provider leaves email pending (fail-closed); email still
pending seven days after the event is dead-lettered as stale.

Payload (`NotificationEvent`):

| Field      | Type                              | Notes                                                                  |
| ---------- | --------------------------------- | ---------------------------------------------------------------------- |
| `id`       | uuid                              | Assigned by `enqueue`; also the email provider idempotency key         |
| `ownerId`  | uuid                              | Row cascades on user deletion                                          |
| `kind`     | `NotificationKind`                | Constrained by `notification_events_kind_check`                        |
| `template` | string                            | Must be a template below; unknown templates throw at render time       |
| `locale`   | `en`, `te` or `hi`                | The owner's stored notification locale at enqueue time                 |
| `payload`  | object of strings, max 4096 bytes | Never rendered into the message; copy is fixed per template and locale |

Notification kinds. Sign-in codes are not a kind and are refused by `enqueue` and `notificationChannels`.

| Kind          | Channel rule (`notificationChannels`)                                            |
| ------------- | -------------------------------------------------------------------------------- |
| `security`    | Always in-app and email; cannot be disabled, never web push                      |
| `application` | Per-kind in-app/email switches; email may be held for the daily digest           |
| `interview`   | Per-kind in-app/email switches; time-sensitive, bypasses quiet hours and digests |
| `job_match`   | Per-kind in-app/email switches; email may be held for the daily digest           |
| `recruiter`   | Per-kind in-app/email switches; email may be held for the daily digest           |
| `digest`      | Email only; the daily summary itself, respects quiet hours                       |
| `marketing`   | Needs the recorded marketing opt-in; in-app only                                 |

Templates (fixed copy in en, te and hi):

| Template               | Notes                                            |
| ---------------------- | ------------------------------------------------ |
| `interview_reminder`   | Fixed copy per locale; payload is never rendered |
| `account_security`     | Fixed copy per locale; payload is never rendered |
| `application_update`   | Fixed copy per locale; payload is never rendered |
| `application_reminder` | Fixed copy per locale; payload is never rendered |
| `job_match_alert`      | Fixed copy per locale; payload is never rendered |
| `recruiter_update`     | Fixed copy per locale; payload is never rendered |
| `digest`               | Fixed copy per locale; payload is never rendered |

Channels:

| Channel    | Notes                                                                |
| ---------- | -------------------------------------------------------------------- |
| `in_app`   | Feed visibility; written already delivered, always immediate         |
| `email`    | Resend to the verified account address; quiet hours/digest may defer |
| `web_push` | Declared in the schema only; never selected, no transport exists     |

Delivery guarantee: at least once per channel. A failed send retries with exponential backoff (one
minute doubling, capped at six hours), at most five attempts, then the delivery is dead-lettered into
`notification_dead_letters`. A permanent refusal (no verified email address) dead-letters at once.
Only a fixed "delivery failed" message is stored, never the error text. A crashed worker's claim is
retried after two minutes, so a transport must tolerate a repeat; the email transport passes the
event id as the provider idempotency key.

Producers today: the publisher worker materializes due interview reminders every pass and runs
job-match alerts (scheduled-discovery postings at or above the owner's threshold, deduped by
fingerprint), application reminders (saved 7 days, applied/interviewing 14 days without a status
change, deduped per status period) and digest release every minute. Held digest email is marked
`digested` and summarized by one `digest` event. The API produces `recruiter` events for employer
owners and admins when an administrator decides employer verification, but only while the recruiter
portal flag is enabled; it is off by default, so that producer is unreachable in production. There
is no marketing or security producer yet; those kinds are selection-complete but unproduced.

## 4. In-app feed validity

Feed items are section 3 events with an `in_app` delivery, newest first, at most 50, excluding
retired items and items older than 90 days. Interview reminders additionally require the round to
still be scheduled in the future with the same reminder instant (epoch-text comparison keeps
microsecond precision); a rescheduled, cancelled, started or deleted round retires its reminder.
Application reminders require the lead to still be in the same status period. Payloads contain
identifiers and times only: no interview title, job title, contact or note text is copied.

## 5. Server-Sent Events on the search stream

`GET /api/searches/:id/events` (`apps/api/src/app.ts`) turns run events into a stream. It is a
view of section 2, not a separate source. Each stream lives at most 25 seconds and the client
reconnects with `Last-Event-ID`.

| SSE event         | Payload                                          | Sent when                                                               |
| ----------------- | ------------------------------------------------ | ----------------------------------------------------------------------- |
| `progress`        | `{ cursor, type, createdAt, sourceProgress }`    | A new run event exists after the cursor; the SSE `id` is the cursor     |
| `reset`           | `{ "reason": "cursor-expired" }`                 | The cursor predates the retained events; the client resynchronises      |
| `snapshot`        | `{ reason, status, retainedFrom, latestCursor }` | After `reset`: run state and retained bounds before replay (8.08)       |
| `settled`         | `{}`                                             | The run reached a terminal status and no events remain; the stream ends |
| `session-expired` | `{}`                                             | The session ended while the stream was open                             |
| `unavailable`     | `{}`                                             | The stream failed on the server; the client reconnects with its cursor  |

Delivery guarantee: at least once and in order per run; a reconnect with the last cursor replays
anything missed. At most two streams per user and 32 overall.

## 6. Sign-in and email-change codes (direct provider sends)

These are not outbox messages. `EmailOtpProvider.send` is called inline by the API
(`packages/core/src/email-otp-delivery.ts`) and the challenge is stored beforehand. The `purpose`
selects the template.

| Purpose                | Payload                                      | Producer                                   | Delivery guarantee                                                                                                                                                                                                   |
| ---------------------- | -------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sign-in`              | `email`, `code`, `idempotencyKey`            | `POST /api/otp/request`                    | At most once from the API. If the provider fails the challenge is invalidated and the caller gets 503; the user requests a new code. The idempotency key is the challenge id so a provider retry cannot double-send. |
| `email-change-current` | `email`, `code`, `idempotencyKey`, `purpose` | `POST /api/account/email-change/request`   | Same. Both codes are sent together; if either fails the whole request is cancelled.                                                                                                                                  |
| `email-change-new`     | `email`, `code`, `idempotencyKey`, `purpose` | `POST /api/account/email-change/request`   | Same.                                                                                                                                                                                                                |
| `recovery-setup`       | `email`, `code`, `idempotencyKey`, `purpose` | `POST /api/account/recovery-email/request` | Same. Sent only to an address that is not already a sign-in address; the reply is the same either way.                                                                                                               |
| `recovery-sign-in`     | `email`, `code`, `idempotencyKey`, `purpose` | `POST /api/recovery/request`               | Same. Sent only to a confirmed recovery address whose cooldown has passed.                                                                                                                                           |

## 7. Payload field contracts

One row per field of every payload the code emits. `scripts/tests/domain-events-doc.test.ts` reads the
field names from the source (the command schema, the migrations, the `NotificationEvent` and
`EmailOtpDeliveryMessage` types, and the SSE writer in `apps/api/src/app.ts`) and fails if a field is
missing here, or listed here but no longer emitted.

The **Personal data** column uses four classes:

| Class    | Meaning                                                                               |
| -------- | ------------------------------------------------------------------------------------- |
| `Direct` | Identifies a person on its own (an email address)                                     |
| `Linked` | An identifier or timestamp tied to one owner account; personal data by linkage        |
| `Secret` | A credential. It is never logged, stored in clear or put in a queue, and is sent once |
| `None`   | A fixed vocabulary value or protocol value that says nothing about a person           |

No payload carries free text from the user (see the common rules).

| Message                  | Field            | Type                                                                                          | Personal data | Notes                                                        |
| ------------------------ | ---------------- | --------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------ |
| `command envelope`       | `id`             | uuid                                                                                          | Linked        | Command id                                                   |
| `command envelope`       | `type`           | enum                                                                                          | None          | Section 1 kinds                                              |
| `command envelope`       | `version`        | literal 1                                                                                     | None          |                                                              |
| `command envelope`       | `aggregateId`    | uuid                                                                                          | Linked        | Search run or resume upload id                               |
| `command envelope`       | `ownerId`        | uuid                                                                                          | Linked        | Owning user                                                  |
| `command envelope`       | `occurredAt`     | ISO datetime                                                                                  | Linked        | Creation time                                                |
| `command envelope`       | `correlationId`  | uuid                                                                                          | Linked        | Equals `aggregateId`                                         |
| `command envelope`       | `causationId`    | uuid, optional                                                                                | Linked        | Not set by any producer                                      |
| `run event row`          | `id`             | uuid                                                                                          | None          | Random event id                                              |
| `run event row`          | `runId`          | uuid                                                                                          | Linked        | The search run                                               |
| `run event row`          | `ownerId`        | uuid                                                                                          | Linked        |                                                              |
| `run event row`          | `type`           | text                                                                                          | None          | Section 2 event types                                        |
| `run event row`          | `createdAt`      | timestamptz                                                                                   | Linked        |                                                              |
| `run event row`          | `sequence`       | bigserial                                                                                     | None          | Orders the events of a run; the SSE cursor                   |
| `notification event`     | `id`             | uuid                                                                                          | Linked        |                                                              |
| `notification event`     | `ownerId`        | uuid                                                                                          | Linked        |                                                              |
| `notification event`     | `kind`           | `NotificationKind`                                                                            | None          | Section 3 kinds                                              |
| `notification event`     | `template`       | string                                                                                        | None          | Section 3 templates                                          |
| `notification event`     | `locale`         | `en`, `te` or `hi`                                                                            | Linked        | The owner language choice                                    |
| `notification event`     | `payload`        | object of strings, max 4096 bytes                                                             | Linked        | Identifiers only, never rendered; a free-text value is a bug |
| `progress`               | `cursor`         | string (bigint)                                                                               | None          | Equals the SSE `id`                                          |
| `progress`               | `type`           | text                                                                                          | None          | Section 2 event types                                        |
| `progress`               | `createdAt`      | ISO datetime                                                                                  | Linked        |                                                              |
| `progress`               | `sourceProgress` | object or null                                                                                | None          | Per-source state/count only; null is unknown                 |
| `reset`                  | `reason`         | `"cursor-expired"`                                                                            | None          |                                                              |
| `snapshot`               | `reason`         | `"cursor-expired"`                                                                            | None          |                                                              |
| `snapshot`               | `status`         | run status                                                                                    | None          |                                                              |
| `snapshot`               | `retainedFrom`   | string (bigint) or null                                                                       | None          | Oldest retained sequence                                     |
| `snapshot`               | `latestCursor`   | string (bigint) or null                                                                       | None          | Newest retained sequence                                     |
| `settled`                | (none)           | `{}`                                                                                          | None          |                                                              |
| `session-expired`        | (none)           | `{}`                                                                                          | None          |                                                              |
| `unavailable`            | (none)           | `{}`                                                                                          | None          |                                                              |
| `email delivery message` | `email`          | string                                                                                        | Direct        | Session-derived or proposed address; never logged            |
| `email delivery message` | `code`           | six digits                                                                                    | Secret        | Sent once; only an HMAC digest is stored                     |
| `email delivery message` | `idempotencyKey` | uuid                                                                                          | Linked        | The challenge id                                             |
| `email delivery message` | `purpose`        | `sign-in`, `email-change-current`, `email-change-new`, `recovery-setup` or `recovery-sign-in` | None          | Selects the template; absent means `sign-in`                 |
| `email delivery message` | `locale`         | `en`, `te` or `hi`                                                                            | Linked        | The requester language choice; absent means `en`             |
