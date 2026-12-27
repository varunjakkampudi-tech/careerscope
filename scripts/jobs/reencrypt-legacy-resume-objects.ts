/**
 * Re-encrypts legacy CSR1 resume objects in place as CSR2 (Stage 4.02).
 *
 * Objects written before the CSR2 envelope encrypt directly with the raw
 * storage key; CSR2 uses an HKDF-derived key with a key id. This job walks
 * every queued upload in id order and asks storage to re-encrypt its object
 * under the same version (atomic rename, verified before and after — see
 * `PrivateFileResumeStorage.reencryptLegacyObject`), so no database
 * reference changes and the plaintext never touches disk.
 *
 * Safety properties:
 * - Fail closed: without configured resume storage (directory + private key
 *   file) the CLI refuses to run. It never invents or accepts a key on the
 *   command line.
 * - Resumable/idempotent: CSR2 objects are skipped untouched, so an
 *   interrupted run is safely re-run from the start; each object is either
 *   fully CSR1 (retried) or fully CSR2 (skipped), never half-written.
 * - One bad object does not stop the rest: failures are counted and the CLI
 *   exits non-zero, so an operator can fix the cause and re-run.
 * - Counts-only output: resume text, owner ids and file names are never
 *   logged.
 *
 * Run once at deploy time, after migrations, with the production storage key
 * present (see docs/operations/DEPLOYMENT.md), alongside the parsed-text
 * backfill. Safe to re-run; a clean pass reports zero re-encrypted and zero
 * failed.
 */

import { Database } from '../../packages/core/src/database.js';
import { installProcessFailureHandlers, logFailure } from '../../packages/core/src/failure.js';
import { configuredFileResumeStorage } from '../../packages/core/src/file-storage.js';
import { resolveDatabaseUrl } from '../../packages/core/src/runtime.js';
import type { ResumeObject } from '../../packages/core/src/storage.js';

interface QueuedUpload extends ResumeObject {
  id: string;
  objectVersion: string;
}

/** Result of one re-encryption pass, for logging or test assertions. */
export interface ReencryptSummary {
  /** Queued uploads examined. */
  scanned: number;
  /** Legacy CSR1 objects rewritten as CSR2. */
  reencrypted: number;
  /** Objects already CSR2, left untouched. */
  alreadyCurrent: number;
  /** Objects that failed verification or storage and need operator attention. */
  failed: number;
}

const defaultBatchSize = 100;

type ReencryptStorage = {
  reencryptLegacyObject(
    object: ResumeObject,
    version: string,
  ): Promise<'reencrypted' | 'already-current'>;
};

/**
 * Re-encrypts every legacy resume object referenced by a queued upload.
 * Takes an already-connected `Database` and storage so tests can run it
 * against fakes or a throwaway database.
 */
export async function reencryptLegacyResumeObjects(
  database: Pick<Database, 'pool'>,
  storage: ReencryptStorage,
  batchSize: number = defaultBatchSize,
): Promise<ReencryptSummary> {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000)
    throw new Error('Re-encryption batch size must be an integer between 1 and 1000');
  const summary: ReencryptSummary = { scanned: 0, reencrypted: 0, alreadyCurrent: 0, failed: 0 };
  let cursor: string | null = null;
  for (;;) {
    const { rows }: { rows: QueuedUpload[] } = await database.pool.query<QueuedUpload>(
      `SELECT id, owner_id AS "ownerId", id AS "resumeId", sha256, bytes,
              content_type AS "contentType", object_version AS "objectVersion"
       FROM resume_uploads
       WHERE status = 'queued' AND object_version IS NOT NULL
         AND ($1::uuid IS NULL OR id > $1::uuid)
       ORDER BY id
       LIMIT $2`,
      [cursor, batchSize],
    );
    if (rows.length === 0) return summary;
    for (const row of rows) {
      summary.scanned += 1;
      cursor = row.id;
      try {
        const outcome = await storage.reencryptLegacyObject(
          {
            ownerId: row.ownerId,
            resumeId: row.resumeId,
            sha256: row.sha256,
            bytes: row.bytes,
            contentType: row.contentType,
          },
          row.objectVersion,
        );
        if (outcome === 'reencrypted') summary.reencrypted += 1;
        else summary.alreadyCurrent += 1;
      } catch {
        // Counts only: the object identity and failure detail stay out of
        // logs; the non-zero exit tells the operator to investigate and
        // re-run, which retries exactly the objects still legacy.
        summary.failed += 1;
      }
    }
    if (rows.length < batchSize) return summary;
  }
}

async function main() {
  const storage = await configuredFileResumeStorage();
  if (!storage)
    throw new Error(
      'Resume storage is not configured; refusing to re-encrypt without the storage key',
    );
  const database = new Database(resolveDatabaseUrl());
  try {
    await storage.initialize();
    const summary = await reencryptLegacyResumeObjects(database, storage);
    process.stdout.write(
      `Legacy resume object re-encryption: ${summary.reencrypted} re-encrypted, ` +
        `${summary.alreadyCurrent} already current, ${summary.failed} failed, ` +
        `${summary.scanned} scanned.\n`,
    );
    if (summary.failed > 0) process.exitCode = 1;
  } finally {
    storage.close();
    await database.close();
  }
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  installProcessFailureHandlers();
  main().catch((error) => {
    logFailure(error, {}, 'Legacy resume object re-encryption failed');
    process.exitCode = 1;
  });
}
