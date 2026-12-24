import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Database } from '../../packages/core/src/database.js';
import { ParsedContentCipher } from '../../packages/core/src/parsed-content-crypto.js';
import { backfillParsedTextEncryption } from './backfill-parsed-text-encryption.js';

test('backfill encrypts legacy plaintext rows in PostgreSQL and is idempotent', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured, 'Backfill integration tests require local PostgreSQL');
  const url = new URL(configured);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  url.pathname = `/${name}`;
  const database = new Database(url.href);
  const cipher = new ParsedContentCipher(randomBytes(32));
  try {
    const migrationsFolder = fileURLToPath(new URL('../../migrations', import.meta.url));
    await migrate(database.db, { migrationsFolder });
    const ownerId = randomUUID();
    await database.pool.query('INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3)', [
      ownerId,
      `${ownerId}@example.test`,
      'synthetic-not-a-login',
    ]);

    async function seedResult(
      key: string,
      status: 'parsed' | 'rejected',
      parsed: unknown,
      envelope: string | null,
    ) {
      const uploadId = randomUUID();
      const commandId = randomUUID();
      await database.pool.query('INSERT INTO outbox_events (id, command) VALUES ($1, $2::jsonb)', [
        commandId,
        JSON.stringify({ id: commandId }),
      ]);
      await database.pool.query(
        `INSERT INTO resume_uploads
           (id, owner_id, idempotency_key, bucket, sha256, bytes, content_type,
            version_group_id, object_version, command_id, status)
         VALUES ($1, $2, $3, 'synthetic-resumes', $4, 100, 'application/pdf', $5, 'synthetic-version', $6, 'queued')`,
        [uploadId, ownerId, key, 'a'.repeat(64), randomUUID(), commandId],
      );
      await database.pool.query(
        `INSERT INTO resume_results
           (upload_id, owner_id, command_id, status, parsed, parsed_text_encrypted, error_code)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
        [
          uploadId,
          ownerId,
          commandId,
          status,
          parsed === null ? null : JSON.stringify(parsed),
          envelope,
          status === 'rejected' ? 'invalid_document' : null,
        ],
      );
      return uploadId;
    }

    const legacyText = 'Synthetic legacy resume text that must not stay readable.';
    const legacyUpload = await seedResult(
      'legacy-upload',
      'parsed',
      { text: legacyText, derived: { techStack: ['React'] } },
      null,
    );
    const modernUpload = await seedResult(
      'modern-upload',
      'parsed',
      { text: '', derived: { techStack: [] } },
      'CSP1.synthetic-already-encrypted',
    );
    void modernUpload;
    const rejectedUpload = await seedResult('rejected-upload', 'rejected', null, null);

    const summary = await backfillParsedTextEncryption(database, cipher, 1);
    assert.deepEqual(summary, { scanned: 1, encrypted: 1, skippedChanged: 0 });

    const legacy = (
      await database.pool.query(
        `SELECT parsed->>'text' AS text, parsed->'derived' AS derived,
                parsed_text_encrypted AS envelope
         FROM resume_results WHERE upload_id = $1`,
        [legacyUpload],
      )
    ).rows[0];
    assert.equal(legacy.text, '');
    assert.deepEqual(legacy.derived, { techStack: ['React'] });
    assert.match(legacy.envelope, /^CSP1\./);
    assert.equal(cipher.decrypt(ownerId, legacyUpload, legacy.envelope), legacyText);

    const rejected = (
      await database.pool.query(
        'SELECT parsed, parsed_text_encrypted AS envelope FROM resume_results WHERE upload_id = $1',
        [rejectedUpload],
      )
    ).rows[0];
    assert.equal(rejected.parsed, null);
    assert.equal(rejected.envelope, null);

    // Re-running after completion changes nothing.
    assert.deepEqual(await backfillParsedTextEncryption(database, cipher, 1), {
      scanned: 0,
      encrypted: 0,
      skippedChanged: 0,
    });
  } finally {
    cipher.close();
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}" WITH (FORCE)`);
    await admin.close();
  }
});
