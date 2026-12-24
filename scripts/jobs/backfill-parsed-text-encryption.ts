/**
 * Re-encrypts legacy plaintext parsed resume text in place (Stage 4.02).
 *
 * Rows written before parsed-text encryption existed hold the extracted text
 * in `resume_results.parsed -> 'text'` with `parsed_text_encrypted` null.
 * New writes store only the `CSP1` envelope and an empty `parsed.text` (see
 * `packages/core/src/parsed-content-crypto.ts` and `resumes.ts`). This job
 * closes the gap for old rows: for each legacy row it encrypts the text with
 * the storage master key, verifies the envelope decrypts back to the exact
 * original, then clears `parsed.text` in the same update.
 *
 * Safety properties:
 * - Fail closed: without configured resume storage (directory + private key
 *   file) the CLI refuses to run. It never invents or accepts a key on the
 *   command line.
 * - Idempotent: rows that already carry an envelope, rejected rows, and rows
 *   with empty text are never selected, so re-running is a no-op.
 * - Batched transactions with `FOR UPDATE SKIP LOCKED`: a concurrent writer
 *   or a second backfill run cannot double-encrypt a row; the update also
 *   re-checks the original plaintext, so a row changed underfoot is left for
 *   the next pass instead of being overwritten.
 * - Counts-only output: resume text, owner ids and envelopes are never
 *   logged.
 *
 * Run once at deploy time, after migrations, with the production storage key
 * present (see docs/operations/DEPLOYMENT.md). Safe to re-run after an
 * interruption; each batch commits independently.
 */

import { Database } from '../../packages/core/src/database.js';
import { installProcessFailureHandlers, logFailure } from '../../packages/core/src/failure.js';
import { configuredFileResumeStorage } from '../../packages/core/src/file-storage.js';
import type { ParsedContentCipher } from '../../packages/core/src/parsed-content-crypto.js';
import { resolveDatabaseUrl } from '../../packages/core/src/runtime.js';

interface LegacyRow {
  uploadId: string;
  ownerId: string;
  text: string;
}

/** Result of one backfill pass, for logging or test assertions. */
export interface BackfillSummary {
  /** Legacy plaintext rows examined across all batches. */
  scanned: number;
  /** Rows re-encrypted and cleared in this pass. */
  encrypted: number;
  /** Rows skipped because they changed between selection and update. */
  skippedChanged: number;
}

const defaultBatchSize = 100;

/**
 * Encrypts every legacy plaintext parsed-text row. Takes an already-connected
 * `Database` and cipher so integration tests can run it against a throwaway
 * database with a synthetic key.
 */
export async function backfillParsedTextEncryption(
  database: Pick<Database, 'pool'>,
  cipher: ParsedContentCipher,
  batchSize: number = defaultBatchSize,
): Promise<BackfillSummary> {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000)
    throw new Error('Backfill batch size must be an integer between 1 and 1000');
  const summary: BackfillSummary = { scanned: 0, encrypted: 0, skippedChanged: 0 };
  for (;;) {
    const client = await database.pool.connect();
    let batchRows = 0;
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<LegacyRow>(
        `SELECT upload_id AS "uploadId", owner_id AS "ownerId",
                parsed->>'text' AS text
         FROM resume_results
         WHERE status = 'parsed'
           AND parsed_text_encrypted IS NULL
           AND coalesce(parsed->>'text', '') <> ''
         ORDER BY upload_id
         LIMIT $1
         FOR UPDATE SKIP LOCKED`,
        [batchSize],
      );
      batchRows = rows.length;
      summary.scanned += rows.length;
      for (const row of rows) {
        const envelope = cipher.encrypt(row.ownerId, row.uploadId, row.text);
        // Never clear the only plaintext copy until the envelope is proven
        // to decrypt back to the exact original for this owner and upload.
        if (cipher.decrypt(row.ownerId, row.uploadId, envelope) !== row.text)
          throw new Error('Parsed text envelope failed round-trip verification');
        const updated = await client.query(
          `UPDATE resume_results
           SET parsed_text_encrypted = $3,
               parsed = jsonb_set(parsed, '{text}', '""'::jsonb)
           WHERE upload_id = $1 AND owner_id = $2
             AND status = 'parsed'
             AND parsed_text_encrypted IS NULL
             AND parsed->>'text' = $4`,
          [row.uploadId, row.ownerId, envelope, row.text],
        );
        if (updated.rowCount === 1) summary.encrypted += 1;
        else summary.skippedChanged += 1;
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    if (batchRows < batchSize) return summary;
  }
}

async function main() {
  const storage = await configuredFileResumeStorage();
  if (!storage)
    throw new Error(
      'Resume storage is not configured; refusing to backfill without the storage key',
    );
  const cipher = storage.parsedContentCipher();
  const database = new Database(resolveDatabaseUrl());
  try {
    const summary = await backfillParsedTextEncryption(database, cipher);
    process.stdout.write(
      `Legacy parsed resume text backfill: ${summary.encrypted} row(s) encrypted, ` +
        `${summary.skippedChanged} skipped as changed, ${summary.scanned} scanned.\n`,
    );
  } finally {
    cipher.close();
    storage.close();
    await database.close();
  }
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  installProcessFailureHandlers();
  main().catch((error) => {
    logFailure(error, {}, 'Parsed text backfill failed');
    process.exitCode = 1;
  });
}
