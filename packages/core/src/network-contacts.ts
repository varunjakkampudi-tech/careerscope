/**
 * Candidate-owned networking contacts tracker (Batch 129, competitor gap).
 * The candidate records people they already know or have spoken to —
 * recruiters, mentors, peers, hiring managers — with their own notes and
 * follow-up dates. CareerScope never discovers, scrapes, messages or
 * verifies these people, and contacts are never shared with recruiters or
 * employers. Persistence is `network_contacts` in `schema.ts`; HTTP routes
 * are in `apps/api/src/app.ts`. Every query is scoped to the owner, one
 * entry per name+company (case-insensitive), capped.
 */

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Database } from './database.js';

/** How the candidate knows this person; candidate-chosen, never inferred. */
export const networkContactRelationships = [
  'recruiter',
  'hiring_manager',
  'mentor',
  'peer',
  'referrer',
  'other',
] as const;
export type NetworkContactRelationship = (typeof networkContactRelationships)[number];

/** Hard cap on contacts per candidate, enforced in the insert itself. */
export const networkContactCap = 200;

/** A real calendar date as YYYY-MM-DD, exactly as the candidate picked it. */
const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be a YYYY-MM-DD date')
  .refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year!, month! - 1, day!));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month! - 1 &&
      date.getUTCDate() === day
    );
  }, 'Date must be a real calendar date');

const optionalText = (max: number) => z.string().trim().max(max).nullable();
const httpsUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    try {
      return new URL(value).protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Profile link must be an https URL');

export const networkContactCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    company: optionalText(200).optional(),
    role: optionalText(160).optional(),
    relationship: z.enum(networkContactRelationships).default('other'),
    email: z.string().trim().email().max(254).nullable().optional(),
    profileUrl: httpsUrl.nullable().optional(),
    lastContactedOn: calendarDate.nullable().optional(),
    nextFollowUpOn: calendarDate.nullable().optional(),
    note: optionalText(2000).optional(),
  })
  .strict();

export const networkContactPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    company: optionalText(200).optional(),
    role: optionalText(160).optional(),
    relationship: z.enum(networkContactRelationships).optional(),
    email: z.string().trim().email().max(254).nullable().optional(),
    profileUrl: httpsUrl.nullable().optional(),
    lastContactedOn: calendarDate.nullable().optional(),
    nextFollowUpOn: calendarDate.nullable().optional(),
    note: optionalText(2000).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export type NetworkContactInput = z.infer<typeof networkContactCreateSchema>;
export type NetworkContactPatch = z.infer<typeof networkContactPatchSchema>;

export interface StoredNetworkContact {
  id: string;
  name: string;
  company: string | null;
  role: string | null;
  relationship: NetworkContactRelationship;
  email: string | null;
  profileUrl: string | null;
  lastContactedOn: string | null;
  nextFollowUpOn: string | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Case-insensitive identity of a contact, matching the unique index. */
export function networkContactKey(name: string, company: string | null | undefined): string {
  return `${name.trim().toLowerCase()}|${(company ?? '').trim().toLowerCase()}`;
}

/** Whether `candidate` duplicates an existing contact, ignoring `excludeId`. */
export function isDuplicateNetworkContact(
  existing: ReadonlyArray<Pick<StoredNetworkContact, 'id' | 'name' | 'company'>>,
  candidate: { name: string; company?: string | null },
  excludeId?: string,
): boolean {
  const key = networkContactKey(candidate.name, candidate.company);
  return existing.some(
    (entry) => entry.id !== excludeId && networkContactKey(entry.name, entry.company) === key,
  );
}

/**
 * Follow-up state for one contact on `today` (YYYY-MM-DD): overdue when the
 * follow-up date has passed, due when it is today, upcoming when it is in
 * the future, and none when the candidate set no follow-up. Pure date
 * comparison; nothing is sent or scheduled from this.
 */
export function networkContactFollowUpState(
  contact: Pick<StoredNetworkContact, 'nextFollowUpOn'>,
  today: string,
): 'overdue' | 'due' | 'upcoming' | 'none' {
  if (!contact.nextFollowUpOn) return 'none';
  if (contact.nextFollowUpOn < today) return 'overdue';
  if (contact.nextFollowUpOn === today) return 'due';
  return 'upcoming';
}

/** Contacts needing attention first: overdue, due, upcoming, then the rest. */
export function sortNetworkContacts<
  T extends Pick<StoredNetworkContact, 'nextFollowUpOn' | 'name'>,
>(contacts: readonly T[], today: string): T[] {
  const rank = { overdue: 0, due: 1, upcoming: 2, none: 3 } as const;
  return [...contacts].sort((a, b) => {
    const byState =
      rank[networkContactFollowUpState(a, today)] - rank[networkContactFollowUpState(b, today)];
    if (byState !== 0) return byState;
    const byDate = (a.nextFollowUpOn ?? '9999-12-31').localeCompare(
      b.nextFollowUpOn ?? '9999-12-31',
    );
    return byDate !== 0 ? byDate : a.name.localeCompare(b.name);
  });
}

const columns = `id, name, company, role, relationship, email,
  profile_url AS "profileUrl", last_contacted_on::text AS "lastContactedOn",
  next_follow_up_on::text AS "nextFollowUpOn", note,
  created_at AS "createdAt", updated_at AS "updatedAt"`;

/** An empty optional field is stored as absent, never as an empty string. */
const storedText = (value: string | null | undefined): string | null =>
  value?.trim() ? value.trim() : null;

/**
 * Postgres access for networking contacts. All methods take `ownerId` and
 * never return or touch another user's rows; a foreign id is
 * indistinguishable from a missing one.
 */
export class NetworkContactRepository {
  constructor(private readonly database: Database) {}

  async list(ownerId: string): Promise<StoredNetworkContact[]> {
    const result = await this.database.pool.query<StoredNetworkContact>(
      `SELECT ${columns} FROM network_contacts
       WHERE owner_id = $1
       ORDER BY next_follow_up_on ASC NULLS LAST, lower(name) ASC, id ASC
       LIMIT ${networkContactCap}`,
      [ownerId],
    );
    return result.rows;
  }

  /**
   * Adds one contact. Cap and duplicate checks run inside the single insert
   * (count guard plus the owner/name/company unique index), so concurrent
   * creates cannot pass either; both refusals surface as `conflict`.
   */
  async create(
    ownerId: string,
    input: NetworkContactInput,
  ): Promise<{ outcome: 'created'; contact: StoredNetworkContact } | { outcome: 'conflict' }> {
    const created = await this.database.pool.query<StoredNetworkContact>(
      `INSERT INTO network_contacts
         (id, owner_id, name, company, role, relationship, email, profile_url,
          last_contacted_on, next_follow_up_on, note)
       SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10::date, $11
       WHERE (SELECT count(*) FROM network_contacts WHERE owner_id = $2) < ${networkContactCap}
       ON CONFLICT (owner_id, lower(name), lower(coalesce(company, ''))) DO NOTHING
       RETURNING ${columns}`,
      [
        randomUUID(),
        ownerId,
        input.name,
        storedText(input.company),
        storedText(input.role),
        input.relationship,
        storedText(input.email),
        storedText(input.profileUrl),
        input.lastContactedOn ?? null,
        input.nextFollowUpOn ?? null,
        storedText(input.note),
      ],
    );
    if (!created.rows[0]) return { outcome: 'conflict' };
    return { outcome: 'created', contact: created.rows[0] };
  }

  /**
   * Updates one owned contact. Optional fields are clearable, so presence
   * flags distinguish "leave unchanged" (absent) from "clear" (explicit
   * null). Renaming onto another of the candidate's own contacts is refused
   * as `duplicate`; a foreign or missing id returns null.
   */
  async update(
    ownerId: string,
    id: string,
    input: NetworkContactPatch,
  ): Promise<StoredNetworkContact | 'duplicate' | null> {
    const updated = await this.database.pool.query<StoredNetworkContact>(
      `UPDATE network_contacts
       SET name = COALESCE($3, name),
           company = CASE WHEN $4 THEN $5 ELSE company END,
           role = CASE WHEN $6 THEN $7 ELSE role END,
           relationship = COALESCE($8, relationship),
           email = CASE WHEN $9 THEN $10 ELSE email END,
           profile_url = CASE WHEN $11 THEN $12 ELSE profile_url END,
           last_contacted_on = CASE WHEN $13 THEN $14::date ELSE last_contacted_on END,
           next_follow_up_on = CASE WHEN $15 THEN $16::date ELSE next_follow_up_on END,
           note = CASE WHEN $17 THEN $18 ELSE note END,
           updated_at = now()
       WHERE owner_id = $1 AND id = $2
         AND NOT EXISTS (
           SELECT 1 FROM network_contacts other
           WHERE other.owner_id = $1 AND other.id <> $2
             AND lower(other.name) = lower(COALESCE($3, network_contacts.name))
             AND lower(coalesce(other.company, '')) =
                 lower(coalesce(CASE WHEN $4 THEN $5 ELSE network_contacts.company END, ''))
         )
       RETURNING ${columns}`,
      [
        ownerId,
        id,
        input.name ?? null,
        input.company !== undefined,
        storedText(input.company),
        input.role !== undefined,
        storedText(input.role),
        input.relationship ?? null,
        input.email !== undefined,
        storedText(input.email),
        input.profileUrl !== undefined,
        storedText(input.profileUrl),
        input.lastContactedOn !== undefined,
        input.lastContactedOn ?? null,
        input.nextFollowUpOn !== undefined,
        input.nextFollowUpOn ?? null,
        input.note !== undefined,
        storedText(input.note),
      ],
    );
    if (updated.rows[0]) return updated.rows[0];
    const owned = await this.database.pool.query(
      'SELECT 1 FROM network_contacts WHERE owner_id = $1 AND id = $2',
      [ownerId, id],
    );
    return owned.rowCount ? 'duplicate' : null;
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    const deleted = await this.database.pool.query(
      'DELETE FROM network_contacts WHERE owner_id = $1 AND id = $2',
      [ownerId, id],
    );
    return (deleted.rowCount ?? 0) > 0;
  }
}
