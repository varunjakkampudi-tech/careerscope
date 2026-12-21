/**
 * Candidate-owned skill study plan (15.11). The skill-gap summary shows
 * which skills are most often missing from the candidate's own saved jobs;
 * this module lets the candidate keep their own plan against those gaps.
 * It is the candidate's plan only: no learning-path content, course,
 * resource or recommendation is generated or stored here, and nothing is
 * shared with recruiters. Persistence is `skill_study_plans` in
 * `schema.ts`; HTTP routes are in `apps/api/src/app.ts`. Every query is
 * scoped to the owner, one entry per skill (case-insensitive), capped.
 */

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Database } from './database.js';

/** Candidate-reported progress on one planned skill; never inferred. */
export const skillStudyPlanStatuses = ['planned', 'learning', 'done'] as const;
export type SkillStudyPlanStatus = (typeof skillStudyPlanStatuses)[number];

/** Hard cap on plan entries per candidate, enforced in the insert itself. */
export const skillStudyPlanCap = 50;

/** A real calendar date as YYYY-MM-DD, exactly as the candidate picked it. */
const targetDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Target date must be a YYYY-MM-DD date')
  .refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year!, month! - 1, day!));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month! - 1 &&
      date.getUTCDate() === day
    );
  }, 'Target date must be a real calendar date');

const skill = z.string().trim().min(1).max(80);
const note = z.string().trim().max(1000).nullable();

export const skillStudyPlanCreateSchema = z
  .object({
    skill,
    status: z.enum(skillStudyPlanStatuses).default('planned'),
    targetDate: targetDate.nullable().optional(),
    note: note.optional(),
  })
  .strict();

export const skillStudyPlanPatchSchema = z
  .object({
    skill: skill.optional(),
    status: z.enum(skillStudyPlanStatuses).optional(),
    targetDate: targetDate.nullable().optional(),
    note: note.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export type SkillStudyPlanInput = z.infer<typeof skillStudyPlanCreateSchema>;
export type SkillStudyPlanPatch = z.infer<typeof skillStudyPlanPatchSchema>;

export interface StoredSkillStudyPlan {
  id: string;
  skill: string;
  status: SkillStudyPlanStatus;
  /** YYYY-MM-DD as captured, or null when the candidate set no target. */
  targetDate: string | null;
  /** The candidate's own note, or null; never generated content. */
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Case-insensitive identity of a planned skill, matching the unique index. */
export function skillStudyPlanKey(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Whether `candidate` duplicates an existing entry (case-insensitive),
 * ignoring the entry being renamed (`excludeId`). Mirrors the database
 * unique index so callers and tests share one rule.
 */
export function isDuplicateSkillStudyPlan(
  existing: ReadonlyArray<Pick<StoredSkillStudyPlan, 'id' | 'skill'>>,
  candidate: string,
  excludeId?: string,
): boolean {
  const key = skillStudyPlanKey(candidate);
  return existing.some((entry) => entry.id !== excludeId && skillStudyPlanKey(entry.skill) === key);
}

/** Whether the candidate is at the per-owner cap; the insert re-checks it. */
export function skillStudyPlanCapReached(count: number): boolean {
  return count >= skillStudyPlanCap;
}

const columns = `id, skill, status, target_date::text AS "targetDate", note,
  created_at AS "createdAt", updated_at AS "updatedAt"`;

/** An empty note is stored as no note, never as an empty string. */
const storedNote = (value: string | null | undefined): string | null =>
  value?.trim() ? value.trim() : null;

/**
 * Postgres access for the study plan. All methods take `ownerId` and never
 * return or touch another user's rows; a foreign id is indistinguishable
 * from a missing one.
 */
export class SkillStudyPlanRepository {
  constructor(private readonly database: Database) {}

  async list(ownerId: string): Promise<StoredSkillStudyPlan[]> {
    const result = await this.database.pool.query<StoredSkillStudyPlan>(
      `SELECT ${columns} FROM skill_study_plans
       WHERE owner_id = $1 ORDER BY created_at ASC, id ASC LIMIT ${skillStudyPlanCap}`,
      [ownerId],
    );
    return result.rows;
  }

  /**
   * Adds one entry. Cap and duplicate checks run inside the single insert
   * (count guard plus the owner/lower(skill) unique index), so concurrent
   * creates cannot pass either; both refusals surface as `conflict`.
   */
  async create(
    ownerId: string,
    input: SkillStudyPlanInput,
  ): Promise<{ outcome: 'created'; plan: StoredSkillStudyPlan } | { outcome: 'conflict' }> {
    const created = await this.database.pool.query<StoredSkillStudyPlan>(
      `INSERT INTO skill_study_plans (id, owner_id, skill, status, target_date, note)
       SELECT $1, $2, $3, $4, $5::date, $6
       WHERE (SELECT count(*) FROM skill_study_plans WHERE owner_id = $2) < ${skillStudyPlanCap}
       ON CONFLICT (owner_id, lower(skill)) DO NOTHING
       RETURNING ${columns}`,
      [
        randomUUID(),
        ownerId,
        input.skill,
        input.status,
        input.targetDate ?? null,
        storedNote(input.note),
      ],
    );
    if (!created.rows[0]) return { outcome: 'conflict' };
    return { outcome: 'created', plan: created.rows[0] };
  }

  /**
   * Updates one owned entry. `targetDate`/`note` are clearable, so presence
   * flags distinguish "leave unchanged" (absent) from "clear" (explicit
   * null). Renaming onto another of the candidate's own skills is refused
   * as `duplicate`; a foreign or missing id returns null.
   */
  async update(
    ownerId: string,
    id: string,
    input: SkillStudyPlanPatch,
  ): Promise<StoredSkillStudyPlan | 'duplicate' | null> {
    const updated = await this.database.pool.query<StoredSkillStudyPlan>(
      `UPDATE skill_study_plans
       SET skill = COALESCE($3, skill), status = COALESCE($4, status),
           target_date = CASE WHEN $5 THEN $6::date ELSE target_date END,
           note = CASE WHEN $7 THEN $8 ELSE note END,
           updated_at = now()
       WHERE owner_id = $1 AND id = $2
         AND NOT EXISTS (
           SELECT 1 FROM skill_study_plans other
           WHERE other.owner_id = $1 AND other.id <> $2
             AND lower(other.skill) = lower(COALESCE($3, skill_study_plans.skill))
         )
       RETURNING ${columns}`,
      [
        ownerId,
        id,
        input.skill ?? null,
        input.status ?? null,
        input.targetDate !== undefined,
        input.targetDate ?? null,
        input.note !== undefined,
        storedNote(input.note),
      ],
    );
    if (updated.rows[0]) return updated.rows[0];
    const owned = await this.database.pool.query(
      'SELECT 1 FROM skill_study_plans WHERE owner_id = $1 AND id = $2',
      [ownerId, id],
    );
    return owned.rowCount ? 'duplicate' : null;
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    const deleted = await this.database.pool.query(
      'DELETE FROM skill_study_plans WHERE owner_id = $1 AND id = $2',
      [ownerId, id],
    );
    return (deleted.rowCount ?? 0) > 0;
  }
}
