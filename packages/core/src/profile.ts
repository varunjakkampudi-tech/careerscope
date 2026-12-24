/**
 * Candidate profile schemas and persistence. The write schema is strict and revision-guarded;
 * `matchingProfile` produces the minimal snapshot copied onto a search run for `@careerscope/matching`.
 */

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  candidateSchema,
  educationLevelOf,
  type EducationLevel,
  preferencesSchema,
  applicationSchema,
  type DerivedResume,
  resumeImportFieldsSchema,
} from '@careerscope/shared';
import type { Command } from './commands.js';
import type { Database } from './database.js';
import { Conflict } from './errors.js';
import { rollback } from './rollback.js';

/**
 * Profile links must be HTTPS and carry no credentials. Empty is allowed.
 * Whitespace and backslashes are refused too: the URL parser percent-encodes
 * a literal space and treats a backslash as a path separator, so the stored
 * text would not be the URL that actually opens (the same rule claim
 * references already enforce).
 */
const link = candidateSchema.shape.portfolio.refine((value) => {
  if (!value) return true;
  if (/[\s\\]/.test(value)) return false;
  // The refinement also runs for values the base URL check already refused
  // (a scheme-less "example.com" is the common case), so parsing must fail
  // as a validation issue, never throw out of safeParse as a server fault.
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}, 'Profile links must use HTTPS without credentials');

/**
 * True when text cannot be stored in the profile JSONB document at all:
 * Postgres jsonb rejects a NUL, and the lone-surrogate escape
 * `JSON.stringify` emits for an unpaired surrogate. Refusing both here
 * answers 400 instead of failing the insert as a server fault. Other
 * control characters are storable and stay a per-field concern.
 */
const hasUnstorableText = (value: string) =>
  value.includes('\0') ||
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value);

/** Recursive form of `hasUnstorableText` over a parsed profile document. */
function containsUnstorableText(value: unknown): boolean {
  if (typeof value === 'string') return hasUnstorableText(value);
  if (Array.isArray(value)) return value.some(containsUnstorableText);
  if (value !== null && typeof value === 'object')
    return Object.values(value).some(containsUnstorableText);
  return false;
}

/**
 * Candidate verification claims (item 3.14) and profile visibility (item 3.15).
 *
 * A claim is candidate-declared evidence metadata only: no identity check, KYC,
 * issuer lookup or document review happens, so the server always stores and
 * returns status `claimed-unverified` and no surface may present a claim as
 * verified. Visibility is private-only until an owner-approved consent model
 * and the B-03 legal gate allow anything else; the only accepted value is
 * `private`, enforced here rather than by hiding options in the client.
 * Both live in the existing profile JSONB document: the list is bounded and
 * owner-scoped, so a separate table/migration would add risk without changing
 * access semantics. Their dedicated endpoints are the only writers after
 * profile creation (a profile save preserves the stored values), which keeps
 * them out of the revision-guarded form save.
 */
export const verificationClaimTypes = [
  'education',
  'employment',
  'certification',
  'identity-document',
  'profile-link',
  'other',
] as const;
export const maximumVerificationClaims = 20;

/** True when the text carries C0/DEL control characters, which have no place in a claim. */
const hasControlCharacters = (value: string) =>
  Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code <= 0x1f || code === 0x7f;
  });

const claimDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    // A claim date is a local calendar date with no timezone attached. The
    // furthest-ahead timezone (UTC+14) can already be on the UTC date plus
    // one, so only a date beyond that is in the future everywhere; comparing
    // against the UTC date alone refused a certificate issued "today" in
    // India during the early-morning IST hours.
    const latestLocalDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return (
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value &&
      value <= latestLocalDate
    );
  }, 'Date must be a real date that is not in the future');

/** What a candidate may declare. Status is never client-writable. */
export const verificationClaimInputSchema = z
  .object({
    type: z.enum(verificationClaimTypes),
    issuer: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .refine(
        (value) => !hasControlCharacters(value) && !hasUnstorableText(value),
        'Issuer must not contain control characters',
      ),
    reference: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .refine((value) => {
        // Plain reference text ("CERT-123") is fine, but anything that
        // looks like a link must be a clean HTTPS URL: dangerous schemes
        // without "//" (javascript:, data:, …), protocol-relative values
        // ("//host", and the backslash spellings "\\host", "/\host" and
        // "\/host" browsers resolve the same way) and whitespace/control
        // characters (which the browser URL parser silently strips, so the
        // opened URL would differ from the stored text) are all refused, so
        // a stored
        // reference can never become an unsafe anchor downstream.
        if (hasControlCharacters(value) || hasUnstorableText(value)) return false;
        if (/^(?:javascript|data|vbscript|file|blob|about):/i.test(value)) return false;
        if (/^[/\\]{2}/.test(value)) return false;
        if (!value.includes('://')) return !/^https?:/i.test(value);
        // Backslash too: browsers treat it as a path separator in an https
        // URL, so the opened URL would differ from the stored text.
        if (/[\s\\]/.test(value)) return false;
        try {
          const url = new URL(value);
          return (
            url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password
          );
        } catch {
          return false;
        }
      }, 'A reference link must use HTTPS without credentials'),
    date: claimDate,
  })
  .strict();
export type VerificationClaimInput = z.infer<typeof verificationClaimInputSchema>;

/** A stored claim. The status literal makes a verified claim unrepresentable. */
export const verificationClaimSchema = verificationClaimInputSchema
  .extend({
    id: z.string().uuid(),
    status: z.literal('claimed-unverified'),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type VerificationClaim = z.infer<typeof verificationClaimSchema>;

export const profilePrivacySchema = z.object({ visibility: z.literal('private') }).strict();
export type ProfilePrivacy = z.infer<typeof profilePrivacySchema>;

/**
 * Reads stored claims defensively: malformed entries are dropped and any
 * stored status is forced back to `claimed-unverified`, so legacy or tampered
 * rows can never surface as verified.
 */
export function normalizeVerificationClaims(value: unknown): VerificationClaim[] {
  if (!Array.isArray(value)) return [];
  const claims: VerificationClaim[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (claims.length >= maximumVerificationClaims) break;
    if (entry === null || typeof entry !== 'object') continue;
    const parsed = verificationClaimSchema.safeParse({
      ...(entry as Record<string, unknown>),
      status: 'claimed-unverified',
    });
    if (!parsed.success || seen.has(parsed.data.id)) continue;
    seen.add(parsed.data.id);
    claims.push(parsed.data);
  }
  return claims;
}

/** Visibility is private-only; any stored value other than `private` is coerced, never honoured. */
export function normalizeProfilePrivacy(value: unknown): ProfilePrivacy {
  void value;
  return { visibility: 'private' };
}

/** Per-section strict schemas; the shared schemas are reused and unknown keys are rejected. */
const fields = {
  candidate: candidateSchema
    .extend({
      email: candidateSchema.shape.email.max(254),
      linkedin: link,
      github: link,
      portfolio: link,
    })
    .strict(),
  preferences: preferencesSchema.strict(),
  application: applicationSchema,
  accessibility: z.object({ reducedMotion: z.boolean().default(false) }).strict(),
  verificationClaims: z
    .array(verificationClaimSchema)
    .max(maximumVerificationClaims)
    .refine(
      (claims) => new Set(claims.map((claim) => claim.id)).size === claims.length,
      'Claim ids must be unique',
    ),
  privacy: profilePrivacySchema,
};

/** What a client may write. Sections are validated together so one failure yields a single generic issue and no field details. */
export const writableProfileSchema = z
  .object({
    candidate: z.unknown(),
    preferences: z.unknown(),
    application: z.unknown(),
    accessibility: z.unknown().optional(),
    verificationClaims: z.unknown().optional(),
    privacy: z.unknown().optional(),
    resumeId: z.string().uuid().nullable().default(null),
    resumeImportFields: resumeImportFieldsSchema.default([]),
  })
  .strict()
  .transform((input, context) => {
    const candidate = fields.candidate.safeParse(input.candidate);
    const preferences = fields.preferences.safeParse(input.preferences);
    const application = fields.application.safeParse(input.application);
    const accessibility = fields.accessibility.safeParse(input.accessibility ?? {});
    const verificationClaims = fields.verificationClaims.safeParse(input.verificationClaims ?? []);
    const privacy = fields.privacy.safeParse(input.privacy ?? { visibility: 'private' });
    const resumeImportFields = resumeImportFieldsSchema.safeParse(input.resumeImportFields);
    const resumeId = z.string().uuid().nullable().safeParse(input.resumeId);
    if (
      !candidate.success ||
      !preferences.success ||
      !application.success ||
      !accessibility.success ||
      !verificationClaims.success ||
      !privacy.success ||
      !resumeImportFields.success ||
      !resumeId.success ||
      (resumeId.data === null && resumeImportFields.data.length > 0) ||
      (resumeId.data !== null && resumeImportFields.data.length === 0) ||
      // The shared section schemas accept a NUL or lone surrogate in free
      // text; the JSONB document cannot store either (see above).
      containsUnstorableText([
        candidate.success ? candidate.data : null,
        preferences.success ? preferences.data : null,
        application.success ? application.data : null,
        verificationClaims.success ? verificationClaims.data : null,
      ])
    ) {
      context.addIssue({ code: 'custom', message: 'Invalid candidate profile' });
      return z.NEVER;
    }
    return {
      candidate: candidate.data,
      preferences: preferences.data,
      application: application.data,
      accessibility: accessibility.data,
      verificationClaims: verificationClaims.data,
      privacy: privacy.data,
      resumeId: resumeId.data,
      resumeImportFields: resumeImportFields.data,
    };
  });

/** A save request: the revision the client last saw (0 for a first save) and the profile. */
export const saveProfileSchema = z
  .object({
    revision: z.number().int().min(0).max(2_147_483_646),
    profile: writableProfileSchema,
  })
  .strict();

/** Validated profile content. */
export type WritableProfile = z.infer<typeof writableProfileSchema>;
export type MatchingProfile = {
  candidate: Pick<WritableProfile['candidate'], 'location'> & {
    /** Highest education level only (7.04); raw entries/institution never snapshot. */
    educationLevel: EducationLevel | null;
  };
  preferences: WritableProfile['preferences'];
  application: Pick<
    WritableProfile['application'],
    'expectedCtc' | 'yearsOfExperience' | 'willingToRelocate'
  >;
  /**
   * Skills/titles/years the most recent successfully-parsed resume derived,
   * or null when the owner has no parsed resume. Snapshotted onto the search
   * at creation time, same as the rest of this profile - never re-fetched
   * mid-run, so a run's scoring stays consistent even if the owner uploads a
   * new resume while it is in flight.
   */
  derived: DerivedResume | null;
};

/** Copies only the fields scoring reads (location, education level only, preferences, three application fields) plus the derived resume data. */
export function matchingProfile(
  profile: WritableProfile,
  derived: DerivedResume | null = null,
): MatchingProfile {
  return {
    candidate: {
      location: profile.candidate.location,
      educationLevel: educationLevelOf([
        ...profile.candidate.education,
        ...(derived?.education ?? []),
      ]),
    },
    preferences: profile.preferences,
    application: {
      expectedCtc: profile.application.expectedCtc,
      yearsOfExperience: profile.application.yearsOfExperience,
      willingToRelocate: profile.application.willingToRelocate,
    },
    derived,
  };
}
/** Canonical JSON (object keys sorted) so a stored JSONB profile compares equal to a fresh parse. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}

/**
 * Whether a save changes anything scoring reads (7.12): the matching profile
 * without derived resume data, so a name/contact/claim edit is not a change
 * while titles, skills, locations, salary or experience are. A first profile
 * (previous null) is a change. A stored profile that no longer parses is
 * treated as changed, so recomputation re-snapshots from the new profile
 * instead of trusting a comparison that cannot be made.
 */
export function matchingProfileChanged(previous: unknown, next: WritableProfile): boolean {
  if (previous === null || previous === undefined) return true;
  const parsed = writableProfileSchema.safeParse(previous);
  if (!parsed.success) return true;
  return canonicalJson(matchingProfile(parsed.data)) !== canonicalJson(matchingProfile(next));
}

/** A stored profile with its revision and the scheduled-discovery toggle, which is stored beside it but is not part of the revisioned data. */
export type ProfileRecord = {
  revision: number;
  profile: WritableProfile;
  updatedAt: Date;
  scheduledDiscoveryEnabled: boolean;
};

/** The profile changed since the client read it; the API maps it to a 409. */
export class ProfileRevisionConflict extends Conflict {
  constructor(message: string) {
    super(message, 'PROFILE_REVISION_CONFLICT');
  }
}

/** Stored claims as a JSON array even for legacy/corrupt rows, so SQL never errors on shape. */
const storedClaimsSql = `CASE WHEN jsonb_typeof(data->'verificationClaims') = 'array'
  THEN data->'verificationClaims' ELSE '[]'::jsonb END`;

/** Postgres access for `candidate_profiles`, keyed by user. */
export class ProfileRepository {
  constructor(private readonly database: Database) {}

  /** The user's profile, or null if none was saved. Claims/privacy are normalized on every read. */
  async get(ownerId: string): Promise<ProfileRecord | null> {
    const result = await this.database.pool.query<ProfileRecord>(
      `SELECT revision, data AS profile, updated_at AS "updatedAt",
              scheduled_discovery_enabled AS "scheduledDiscoveryEnabled"
       FROM candidate_profiles WHERE owner_id = $1`,
      [ownerId],
    );
    const record = result.rows[0];
    if (!record) return null;
    return {
      ...record,
      profile: {
        ...record.profile,
        verificationClaims: normalizeVerificationClaims(record.profile.verificationClaims),
        privacy: normalizeProfilePrivacy(record.profile.privacy),
      },
    };
  }

  /** The owner's claims only; there is no cross-owner or public read path. */
  async listVerificationClaims(ownerId: string): Promise<VerificationClaim[]> {
    const record = await this.get(ownerId);
    return record?.profile.verificationClaims ?? [];
  }

  /**
   * Adds one claimed-unverified claim atomically. Requires a saved profile;
   * the append and the bound check are one statement scoped to the owner row.
   */
  async addVerificationClaim(ownerId: string, input: unknown): Promise<VerificationClaim> {
    const parsed = verificationClaimInputSchema.parse(input);
    const now = new Date().toISOString();
    const claim: VerificationClaim = {
      ...parsed,
      id: randomUUID(),
      status: 'claimed-unverified',
      createdAt: now,
      updatedAt: now,
    };
    const result = await this.database.pool.query(
      `UPDATE candidate_profiles
       SET data = jsonb_set(data, '{verificationClaims}',
             (${storedClaimsSql}) || $2::jsonb),
           updated_at = now()
       WHERE owner_id = $1
         AND jsonb_array_length(${storedClaimsSql}) < ${maximumVerificationClaims}`,
      [ownerId, JSON.stringify(claim)],
    );
    if (result.rowCount === 0) {
      if (!(await this.get(ownerId)))
        throw new Conflict('Save your profile before adding a claim', 'PROFILE_NOT_SAVED');
      throw new Conflict('Verification claim limit reached', 'CLAIM_LIMIT_REACHED');
    }
    return claim;
  }

  /**
   * Edits one of the owner's claims; status stays claimed-unverified and the
   * original id/createdAt are preserved by merging only the editable fields.
   * Returns null when the id is not one of the owner's claims (including when
   * it belongs to another owner), so callers answer a plain 404.
   */
  async updateVerificationClaim(
    ownerId: string,
    claimId: string,
    input: unknown,
  ): Promise<VerificationClaim | null> {
    const id = z.string().uuid().parse(claimId);
    const parsed = verificationClaimInputSchema.parse(input);
    const patch = { ...parsed, status: 'claimed-unverified', updatedAt: new Date().toISOString() };
    const result = await this.database.pool.query<{ claims: unknown }>(
      // WITH ORDINALITY + ORDER BY: jsonb_agg without an ordering may
      // return the claims in any order, silently reshuffling the list the
      // candidate sees on every edit.
      `UPDATE candidate_profiles
       SET data = jsonb_set(data, '{verificationClaims}', COALESCE((
             SELECT jsonb_agg(
               CASE WHEN elem->>'id' = $2 THEN elem || $3::jsonb ELSE elem END
               ORDER BY ordinality)
             FROM jsonb_array_elements(${storedClaimsSql}) WITH ORDINALITY AS claim(elem, ordinality)), '[]'::jsonb)),
           updated_at = now()
       WHERE owner_id = $1
         AND EXISTS (SELECT 1 FROM jsonb_array_elements(${storedClaimsSql}) AS elem
                     WHERE elem->>'id' = $2)
       RETURNING data->'verificationClaims' AS claims`,
      [ownerId, id, JSON.stringify(patch)],
    );
    if (!result.rows[0]) return null;
    return (
      normalizeVerificationClaims(result.rows[0].claims).find((claim) => claim.id === id) ?? null
    );
  }

  /** Deletes one of the owner's claims; false when the id is not theirs. */
  async deleteVerificationClaim(ownerId: string, claimId: string): Promise<boolean> {
    const id = z.string().uuid().parse(claimId);
    const result = await this.database.pool.query(
      `UPDATE candidate_profiles
       SET data = jsonb_set(data, '{verificationClaims}', COALESCE((
             SELECT jsonb_agg(elem ORDER BY ordinality)
             FROM jsonb_array_elements(${storedClaimsSql}) WITH ORDINALITY AS claim(elem, ordinality)
             WHERE elem->>'id' <> $2), '[]'::jsonb)),
           updated_at = now()
       WHERE owner_id = $1
         AND EXISTS (SELECT 1 FROM jsonb_array_elements(${storedClaimsSql}) AS elem
                     WHERE elem->>'id' = $2)`,
      [ownerId, id],
    );
    return result.rowCount === 1;
  }

  /** Current visibility. Private-only by construction, for every owner and for no profile. */
  async getVisibility(ownerId: string): Promise<ProfilePrivacy> {
    const record = await this.get(ownerId);
    return normalizeProfilePrivacy(record?.profile.privacy);
  }

  /**
   * Records the explicit visibility setting. Only `private` parses; any
   * public/recruiter value is rejected before storage is touched.
   */
  async setVisibility(ownerId: string, input: unknown): Promise<ProfilePrivacy> {
    const privacy = profilePrivacySchema.parse(input);
    const result = await this.database.pool.query(
      `UPDATE candidate_profiles
       SET data = jsonb_set(data, '{privacy}', $2::jsonb), updated_at = now()
       WHERE owner_id = $1`,
      [ownerId, JSON.stringify(privacy)],
    );
    if (result.rowCount === 0)
      throw new Conflict('Save your profile before changing visibility', 'PROFILE_NOT_SAVED');
    return privacy;
  }

  /**
   * Toggles unattended discovery. A separate write path from `save()` on purpose: it is a
   * standalone setting outside the revision-guarded profile data, so it never requires or
   * consumes a profile revision. Throws `Conflict` if no profile has been saved yet.
   */
  async setScheduledDiscoveryEnabled(ownerId: string, enabled: boolean): Promise<boolean> {
    const result = await this.database.pool.query(
      'UPDATE candidate_profiles SET scheduled_discovery_enabled = $2 WHERE owner_id = $1',
      [ownerId, enabled],
    );
    if (result.rowCount === 0)
      throw new Conflict('Save your profile before enabling discovery', 'PROFILE_NOT_SAVED');
    return enabled;
  }

  /**
   * Creates the profile (revision 0 means create) or updates it only if the stored revision still
   * matches; either way an unmatched revision raises `ProfileRevisionConflict`. Each update increments the revision.
   *
   * 7.12: the save is one transaction under the same owner advisory lock the
   * recompute worker, resume-parse settlement and lead creation use, so a
   * profile change can never interleave with a recompute snapshot/completion.
   * When the matching-relevant profile changed and recomputable searches
   * exist, a durable `search.recompute` command is enqueued in the same
   * transaction (same envelope shape as the resume-parse trigger); stored
   * matches then refresh asynchronously when the worker settles. A
   * non-matching edit enqueues nothing, and with no searches there is
   * nothing to rescore, so no command is written.
   */
  async save(ownerId: string, input: unknown): Promise<ProfileRecord> {
    const { revision, profile } = saveProfileSchema.parse(input);
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [ownerId]);
      const previous = await client.query<{ profile: unknown }>(
        'SELECT data AS profile FROM candidate_profiles WHERE owner_id = $1',
        [ownerId],
      );
      // The route checks the import source before calling save(), but that
      // check is outside this transaction: a resume deleted in between
      // (deleteSettled takes the same owner advisory lock and clears the
      // profile's source metadata) must not be re-pointed at by this save.
      // Re-check under the lock so the stored resumeId always names one of
      // the owner's parsed resumes.
      if (profile.resumeId) {
        const source = await client.query(
          `SELECT 1 FROM resume_results
           WHERE owner_id = $1 AND upload_id = $2 AND status = 'parsed'`,
          [ownerId, profile.resumeId],
        );
        if (!source.rowCount)
          throw new Conflict(
            'The selected resume is no longer available for review',
            'RESUME_SOURCE_UNAVAILABLE',
          );
      }
      const result =
        revision === 0
          ? await client.query<ProfileRecord>(
              `INSERT INTO candidate_profiles (owner_id, data, revision)
          VALUES ($1, $2::jsonb, 1) ON CONFLICT (owner_id) DO NOTHING
          RETURNING revision, data AS profile, updated_at AS "updatedAt",
                    scheduled_discovery_enabled AS "scheduledDiscoveryEnabled"`,
              [ownerId, JSON.stringify(profile)],
            )
          : await client.query<ProfileRecord>(
              // Claims and privacy have their own endpoints as sole writers after
              // creation; a form save (possibly holding a stale snapshot) must
              // never overwrite them, so the stored values win on update.
              `UPDATE candidate_profiles
          SET data = $2::jsonb || jsonb_build_object(
                'verificationClaims', ${storedClaimsSql},
                'privacy', CASE WHEN data->'privacy' = '{"visibility":"private"}'::jsonb
                  THEN data->'privacy' ELSE '{"visibility":"private"}'::jsonb END),
              revision = revision + 1, updated_at = now()
          WHERE owner_id = $1 AND revision = $3
          RETURNING revision, data AS profile, updated_at AS "updatedAt",
                    scheduled_discovery_enabled AS "scheduledDiscoveryEnabled"`,
              [ownerId, JSON.stringify(profile), revision],
            );
      const record = result.rows[0];
      if (!record) throw new ProfileRevisionConflict('Profile revision changed');
      if (matchingProfileChanged(previous.rows[0]?.profile ?? null, profile)) {
        const searches = await client.query(
          `SELECT 1 FROM search_runs WHERE owner_id = $1
           AND status IN ('queued', 'running', 'completed', 'partial') LIMIT 1`,
          [ownerId],
        );
        if (searches.rowCount) {
          const recompute: Command = {
            id: randomUUID(),
            type: 'search.recompute',
            version: 1,
            aggregateId: ownerId,
            ownerId,
            occurredAt: new Date().toISOString(),
            correlationId: ownerId,
          };
          await client.query('INSERT INTO outbox_events (id, command) VALUES ($1, $2::jsonb)', [
            recompute.id,
            JSON.stringify(recompute),
          ]);
        }
      }
      await client.query('COMMIT');
      return {
        ...record,
        profile: {
          ...record.profile,
          verificationClaims: normalizeVerificationClaims(record.profile.verificationClaims),
          privacy: normalizeProfilePrivacy(record.profile.privacy),
        },
      };
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }
}
