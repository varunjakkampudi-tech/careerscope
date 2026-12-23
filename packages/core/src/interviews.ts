/**
 * Interview rounds attached to a saved lead: validation and persistence with revision guarding.
 * Linked documents are parsed resumes from `resumes.ts`; reminders are published by `notifications.ts`.
 */

import { rollback } from './rollback.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Database } from './database.js';
import { Conflict } from './errors.js';
import { generateIcs } from '@careerscope/shared';

/** A contact at the employer. Free text, stored as JSON with the round and never used for outbound mail. */
const contactSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    role: z.string().trim().max(120).nullable(),
    email: z.string().trim().email().max(254).nullable(),
  })
  .strict();

const checklistItemSchema = z
  .object({
    id: z.string().uuid(),
    label: z.string().trim().min(1).max(200),
    completed: z.boolean(),
  })
  .strict();

/**
 * Write-path text guards. Single-line fields (title, contact name/role,
 * checklist label) refuse control characters: the title is copied into the
 * calendar export, where a raw control byte makes the .ics file malformed
 * for every round in it, not only this one. Multi-line fields (notes,
 * feedback) keep tab/newline and refuse the other controls. The read
 * schemas above stay permissive so a legacy stored row can never make a
 * lead's rounds unreadable.
 */
const noControlCharacters = (value: string) => !/\p{Cc}/u.test(value);
const noStrayControlCharacters = (value: string) => !/\p{Cc}/u.test(value.replace(/[\t\n\r]/g, ''));
const singleLineText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(noControlCharacters, 'Text must not contain control characters');
const multiLineText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine(noStrayControlCharacters, 'Text must not contain control characters');
const writeContactSchema = contactSchema.extend({
  name: singleLineText(120),
  role: z
    .string()
    .trim()
    .max(120)
    .refine(noControlCharacters, 'Text must not contain control characters')
    .nullable(),
});
const writeChecklistItemSchema = checklistItemSchema.extend({ label: singleLineText(200) });

/**
 * Interview instants are bounded to a plausible calendar range. An
 * unbounded year (9999, or before 1970) is accepted by the datetime check
 * and stored, then breaks the calendar export's four-digit RFC 5545 years
 * for the whole file and can never produce a sane reminder.
 */
const interviewDateTime = z
  .string()
  .datetime({ offset: true })
  .refine((value) => {
    const year = new Date(value).getUTCFullYear();
    return year >= 1970 && year <= 2100;
  }, 'Date must be between 1970 and 2100');

/** Fields shared by create and update. `reminderAt` is checked against `startsAt` in `validateCommonInput`. */
const commonInput = z
  .object({
    title: singleLineText(120),
    startsAt: interviewDateTime,
    timeZone: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: value });
          return true;
        } catch {
          return false;
        }
      }, 'Unknown IANA timezone'),
    format: z.enum(['video', 'phone', 'onsite', 'other']),
    status: z.enum(['scheduled', 'completed', 'cancelled']),
    contacts: z.array(writeContactSchema).max(10),
    checklist: z.array(writeChecklistItemSchema).max(30),
    notes: z
      .string()
      .max(10000)
      .refine(noStrayControlCharacters, 'Text must not contain control characters'),
    reminderAt: interviewDateTime.nullable(),
    // Structured feedback (11.12), recorded by the candidate only — never an
    // employer-claimed decision. Optional so existing clients keep working:
    // omitted on create means the pending/empty defaults, omitted on update
    // preserves the stored feedback.
    feedbackOutcome: z.enum(['pending', 'advanced', 'rejected', 'offer', 'no_decision']).optional(),
    feedbackOutcomeReason: multiLineText(1000).optional(),
    feedbackStrengths: multiLineText(2000).optional(),
    feedbackImprovements: multiLineText(2000).optional(),
    feedbackFollowUpAction: multiLineText(500).optional(),
    feedbackFollowUpAt: interviewDateTime.nullable().optional(),
    resumeUploadIds: z.array(z.string().uuid()).max(10),
  })
  .strict();

/** Cross-field checks: unique checklist ids and documents, and a reminder strictly before the interview. */
function validateCommonInput(input: z.infer<typeof commonInput>, context: z.RefinementCtx): void {
  if (new Set(input.checklist.map((item) => item.id)).size !== input.checklist.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['checklist'],
      message: 'Duplicate item',
    });
  }
  if (new Set(input.resumeUploadIds).size !== input.resumeUploadIds.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['resumeUploadIds'],
      message: 'Duplicate document',
    });
  }
  if (input.feedbackFollowUpAt && !input.feedbackFollowUpAction) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['feedbackFollowUpAction'],
      message: 'A follow-up date needs a follow-up action',
    });
  }
  // Feedback cannot be chased before the interview happens: an earlier
  // date would surface in the follow-up queue/reminders as due work for a
  // round that has not taken place.
  if (
    input.feedbackFollowUpAt &&
    Date.parse(input.feedbackFollowUpAt) < Date.parse(input.startsAt)
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['feedbackFollowUpAt'],
      message: 'Feedback follow-up must not be before the interview',
    });
  }
  if (input.reminderAt && Date.parse(input.reminderAt) >= Date.parse(input.startsAt)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['reminderAt'],
      message: 'Reminder must be before the interview',
    });
  }
}

/** Body for creating a round. */
export const createInterviewRoundSchema = commonInput.superRefine(validateCommonInput);
/** Body for updating a round; carries the `revision` the client last saw. */
export const updateInterviewRoundSchema = commonInput
  .extend({ revision: z.number().int().min(1).max(2_147_483_646) })
  .superRefine(validateCommonInput);

export type InterviewRoundInput = z.infer<typeof createInterviewRoundSchema>;
export type InterviewFeedbackOutcome =
  'pending' | 'advanced' | 'rejected' | 'offer' | 'no_decision';

export type InterviewRound = Omit<
  InterviewRoundInput,
  | 'startsAt'
  | 'reminderAt'
  | 'feedbackOutcome'
  | 'feedbackOutcomeReason'
  | 'feedbackStrengths'
  | 'feedbackImprovements'
  | 'feedbackFollowUpAction'
  | 'feedbackFollowUpAt'
> & {
  id: string;
  leadId: string;
  startsAt: Date;
  reminderAt: Date | null;
  feedbackOutcome: InterviewFeedbackOutcome;
  feedbackOutcomeReason: string;
  feedbackStrengths: string;
  feedbackImprovements: string;
  feedbackFollowUpAction: string;
  feedbackFollowUpAt: Date | null;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
};

/** The round changed since the client read it; the API maps it to a 409. */
export class InterviewRevisionConflict extends Conflict {
  constructor() {
    super('Interview round changed; reload before saving', 'INTERVIEW_REVISION_CONFLICT');
  }
}

/** Postgres access for `interview_rounds`. Every query is scoped by `owner_id`, and rounds hang off the user's own saved leads. */
export class InterviewRepository {
  constructor(private readonly database: Database) {}

  /** Rounds for a lead ordered by start time, or null if the lead is not the user's. */
  async listForLead(ownerId: string, leadId: string): Promise<InterviewRound[] | null> {
    const lead = await this.database.pool.query(
      'SELECT id FROM saved_leads WHERE owner_id = $1 AND id = $2',
      [ownerId, leadId],
    );
    if (!lead.rowCount) return null;
    const result = await this.database.pool.query<InterviewRound>(
      `SELECT ${columns},
         ARRAY(SELECT document.upload_id::text FROM interview_round_documents document
               WHERE document.owner_id = round.owner_id AND document.round_id = round.id
               ORDER BY document.upload_id) AS "resumeUploadIds"
       FROM interview_rounds round
       WHERE round.owner_id = $1 AND round.lead_id = $2
       ORDER BY round.starts_at, round.id`,
      [ownerId, leadId],
    );
    return result.rows.map(hydrate);
  }

  /** Creates a round on one of the user's leads, or returns null if the lead is not theirs. Linked documents must be the user's parsed resumes. */
  async create(ownerId: string, leadId: string, value: unknown): Promise<InterviewRound | null> {
    const input = createInterviewRoundSchema.parse(value);
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      // FOR SHARE keeps the lead from being deleted while the round is inserted.
      const lead = await client.query(
        'SELECT id FROM saved_leads WHERE owner_id = $1 AND id = $2 FOR SHARE',
        [ownerId, leadId],
      );
      if (!lead.rowCount) {
        await rollback(client);
        return null;
      }
      await assertOwnedDocuments(client, ownerId, input.resumeUploadIds);
      const id = randomUUID();
      await client.query(
        `INSERT INTO interview_rounds
          (id, owner_id, lead_id, title, starts_at, time_zone, format, status,
           contacts, checklist, notes, reminder_at, feedback_outcome,
           feedback_outcome_reason, feedback_strengths, feedback_improvements,
           feedback_follow_up_action, feedback_follow_up_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12,
                 $13, $14, $15, $16, $17, $18)`,
        [
          id,
          ownerId,
          leadId,
          input.title,
          input.startsAt,
          input.timeZone,
          input.format,
          input.status,
          JSON.stringify(input.contacts),
          JSON.stringify(input.checklist),
          input.notes,
          input.reminderAt,
          input.feedbackOutcome ?? 'pending',
          input.feedbackOutcomeReason ?? '',
          input.feedbackStrengths ?? '',
          input.feedbackImprovements ?? '',
          input.feedbackFollowUpAction ?? '',
          input.feedbackFollowUpAt ?? null,
        ],
      );
      await insertDocuments(client, ownerId, id, input.resumeUploadIds);
      const result = await client.query<InterviewRound>(
        `SELECT ${columns}, $3::uuid[]::text[] AS "resumeUploadIds"
         FROM interview_rounds round WHERE round.owner_id = $1 AND round.id = $2`,
        [ownerId, id, input.resumeUploadIds],
      );
      await client.query('COMMIT');
      const created = result.rows[0];
      return created ? hydrate(created) : null;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Replaces a round under a row lock. A stale `revision` throws `InterviewRevisionConflict`. Any
   * notification whose reminder no longer matches the round (rescheduled, cancelled or completed) is retired.
   */
  async update(ownerId: string, id: string, value: unknown): Promise<InterviewRound | null> {
    const input = updateInterviewRoundSchema.parse(value);
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query<{
        revision: number;
        feedbackOutcome: InterviewFeedbackOutcome;
        feedbackOutcomeReason: string;
        feedbackStrengths: string;
        feedbackImprovements: string;
        feedbackFollowUpAction: string;
        feedbackFollowUpAt: Date | null;
      }>(
        `SELECT revision, feedback_outcome AS "feedbackOutcome",
                feedback_outcome_reason AS "feedbackOutcomeReason",
                feedback_strengths AS "feedbackStrengths",
                feedback_improvements AS "feedbackImprovements",
                feedback_follow_up_action AS "feedbackFollowUpAction",
                feedback_follow_up_at AS "feedbackFollowUpAt"
           FROM interview_rounds WHERE owner_id = $1 AND id = $2 FOR UPDATE`,
        [ownerId, id],
      );
      if (!current.rowCount) {
        await rollback(client);
        return null;
      }
      if (current.rows[0]!.revision !== input.revision) throw new InterviewRevisionConflict();
      await assertOwnedDocuments(client, ownerId, input.resumeUploadIds);
      const stored = current.rows[0]!;
      // Omitted feedback fields preserve the stored values so older clients
      // updating other fields never erase recorded feedback. The resolved
      // pair is re-checked because a date may be inherited.
      const feedbackFollowUpAction = input.feedbackFollowUpAction ?? stored.feedbackFollowUpAction;
      const feedbackFollowUpAt =
        input.feedbackFollowUpAt === undefined
          ? stored.feedbackFollowUpAt
          : input.feedbackFollowUpAt;
      if (feedbackFollowUpAt && !feedbackFollowUpAction) {
        throw new z.ZodError([
          {
            code: z.ZodIssueCode.custom,
            path: ['feedbackFollowUpAction'],
            message: 'A follow-up date needs a follow-up action',
          },
        ]);
      }
      // Same check on the resolved pair: rescheduling the round past an
      // inherited follow-up date must not silently store a chase date
      // from before the interview.
      if (
        feedbackFollowUpAt &&
        new Date(feedbackFollowUpAt).getTime() < Date.parse(input.startsAt)
      ) {
        throw new z.ZodError([
          {
            code: z.ZodIssueCode.custom,
            path: ['feedbackFollowUpAt'],
            message: 'Feedback follow-up must not be before the interview',
          },
        ]);
      }
      await client.query(
        `UPDATE interview_rounds SET title = $3, starts_at = $4, time_zone = $5,
           format = $6, status = $7, contacts = $8::jsonb, checklist = $9::jsonb,
           notes = $10, reminder_at = $11, feedback_outcome = $12,
           feedback_outcome_reason = $13, feedback_strengths = $14,
           feedback_improvements = $15, feedback_follow_up_action = $16,
           feedback_follow_up_at = $17, revision = revision + 1, updated_at = now()
         WHERE owner_id = $1 AND id = $2 AND revision = $18`,
        [
          ownerId,
          id,
          input.title,
          input.startsAt,
          input.timeZone,
          input.format,
          input.status,
          JSON.stringify(input.contacts),
          JSON.stringify(input.checklist),
          input.notes,
          input.reminderAt,
          input.feedbackOutcome ?? stored.feedbackOutcome,
          input.feedbackOutcomeReason ?? stored.feedbackOutcomeReason,
          input.feedbackStrengths ?? stored.feedbackStrengths,
          input.feedbackImprovements ?? stored.feedbackImprovements,
          feedbackFollowUpAction,
          feedbackFollowUpAt,
          input.revision,
        ],
      );
      await client.query(
        'DELETE FROM interview_round_documents WHERE owner_id = $1 AND round_id = $2',
        [ownerId, id],
      );
      // Retire spine reminder events whose schedule no longer matches this
      // round. Epoch-text comparison keeps microsecond precision.
      await client.query(
        `UPDATE notification_events event SET retired_at = now()
         WHERE event.owner_id = $1 AND event.kind = 'interview'
           AND event.payload->>'roundId' = $2::text
           AND event.retired_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM interview_rounds round
             WHERE round.owner_id = event.owner_id
               AND round.id::text = event.payload->>'roundId'
               AND round.status = 'scheduled'
               AND round.starts_at > now()
               AND extract(epoch FROM round.reminder_at)::text = event.payload->>'reminderEpoch'
           )`,
        [ownerId, id],
      );
      await insertDocuments(client, ownerId, id, input.resumeUploadIds);
      const result = await client.query<InterviewRound>(
        `SELECT ${columns}, $3::uuid[]::text[] AS "resumeUploadIds"
         FROM interview_rounds round WHERE round.owner_id = $1 AND round.id = $2`,
        [ownerId, id, input.resumeUploadIds],
      );
      await client.query('COMMIT');
      const updated = result.rows[0];
      return updated ? hydrate(updated) : null;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }
  /**
   * The owner's rounds for the calendar export, bounded so one export cannot
   * grow without limit. Upcoming rounds are selected first (soonest first),
   * then the most recent past rounds: ordering purely by start time would
   * let years of old rounds fill the bound and silently drop the interviews
   * the export exists for. `truncated` says plainly when rounds were left
   * out, and the returned rounds are in start-time order for the file.
   */
  async listAll(
    ownerId: string,
    limit = 1000,
  ): Promise<{ rounds: InterviewRound[]; truncated: boolean }> {
    const bounded = Math.min(Math.max(limit, 1), 5000);
    const result = await this.database.pool.query<InterviewRound>(
      `SELECT ${columns},
         ARRAY(SELECT document.upload_id::text FROM interview_round_documents document
               WHERE document.owner_id = round.owner_id AND document.round_id = round.id
               ORDER BY document.upload_id) AS "resumeUploadIds"
       FROM interview_rounds round
       WHERE round.owner_id = $1
       ORDER BY (round.starts_at >= now()) DESC,
                CASE WHEN round.starts_at >= now() THEN round.starts_at END ASC,
                CASE WHEN round.starts_at < now() THEN round.starts_at END DESC,
                round.id
       LIMIT $2`,
      [ownerId, bounded + 1],
    );
    const truncated = result.rows.length > bounded;
    const rounds = result.rows
      .slice(0, bounded)
      .map(hydrate)
      .sort(
        (a, b) =>
          new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime() ||
          a.id.localeCompare(b.id),
      );
    return { rounds, truncated };
  }
}

/**
 * RFC 5545 calendar export of the owner's interview rounds (11.13). Consent-based
 * download only: CareerScope never sends invites or syncs a calendar account.
 * Cancelled rounds export as CANCELLED so an imported copy updates instead of
 * lingering; contact emails and notes stay out of the file.
 */
export function buildInterviewCalendar(rounds: InterviewRound[], dtstamp: Date): string {
  return generateIcs(
    rounds.map((round) => ({
      uid: `interview-${round.id}@careerscope`,
      title: round.title,
      start: round.startsAt,
      description: `Format: ${round.format}. Time zone: ${round.timeZone}.`,
      status:
        round.status === 'cancelled'
          ? ('CANCELLED' as const)
          : round.status === 'completed'
            ? ('CONFIRMED' as const)
            : ('TENTATIVE' as const),
      sequence: round.revision,
    })),
    { dtstamp, calendarName: 'CareerScope interviews' },
  );
}

/** Column list mapping `interview_rounds` (aliased `round`) onto `InterviewRound`. */
const columns = `round.id, round.lead_id AS "leadId", round.title,
   round.starts_at AS "startsAt", round.time_zone AS "timeZone", round.format, round.status,
   round.contacts, round.checklist, round.notes, round.reminder_at AS "reminderAt",
   round.feedback_outcome AS "feedbackOutcome",
   round.feedback_outcome_reason AS "feedbackOutcomeReason",
   round.feedback_strengths AS "feedbackStrengths",
   round.feedback_improvements AS "feedbackImprovements",
   round.feedback_follow_up_action AS "feedbackFollowUpAction",
   round.feedback_follow_up_at AS "feedbackFollowUpAt",
   round.revision, round.created_at AS "createdAt", round.updated_at AS "updatedAt"`;

/** Re-validates JSON columns and ids read from the database before returning them. */
function hydrate(row: InterviewRound): InterviewRound {
  const safeContacts = z.array(contactSchema).parse(row.contacts);
  const safeChecklist = z.array(checklistItemSchema).parse(row.checklist);
  const resumeUploadIds = z.array(z.string().uuid()).parse(row.resumeUploadIds);
  return { ...row, contacts: safeContacts, checklist: safeChecklist, resumeUploadIds };
}

/** Throws a validation error unless every id is one of the user's queued uploads with a parsed result. The key-share lock stops a concurrent delete before the link is inserted. */
async function assertOwnedDocuments(
  client: import('pg').PoolClient,
  ownerId: string,
  ids: string[],
): Promise<void> {
  if (ids.length === 0) return;
  const result = await client.query(
    `SELECT upload.id FROM resume_uploads upload
     JOIN resume_results result ON result.owner_id = upload.owner_id AND result.upload_id = upload.id
     WHERE upload.owner_id = $1 AND upload.id = ANY($2::uuid[])
       AND upload.status = 'queued' AND result.status = 'parsed'
     FOR KEY SHARE OF upload`,
    [ownerId, ids],
  );
  if (result.rowCount !== ids.length) {
    throw new z.ZodError([
      {
        code: z.ZodIssueCode.custom,
        path: ['resumeUploadIds'],
        message: 'One or more documents are unavailable',
      },
    ]);
  }
}

/** Links each upload to the round. Callers run it in the same transaction as the round write. */
async function insertDocuments(
  client: import('pg').PoolClient,
  ownerId: string,
  roundId: string,
  ids: string[],
): Promise<void> {
  for (const uploadId of ids) {
    await client.query(
      `INSERT INTO interview_round_documents (owner_id, round_id, upload_id)
       VALUES ($1, $2, $3)`,
      [ownerId, roundId, uploadId],
    );
  }
}
