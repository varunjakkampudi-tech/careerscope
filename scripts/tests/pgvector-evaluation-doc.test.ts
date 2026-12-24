import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const document = read('docs/architecture/PGVECTOR-EVALUATION.md');

// Stage 7.13 is a conditional evaluation item. These assertions pin the
// recorded decision so the document cannot silently drift into an adoption
// claim, and so adoption cannot land in the schema without the triggers and
// benchmark the evaluation requires first. The item stays partial until a
// trigger holds and that benchmark exists.
test('the pgvector evaluation records a deferred decision with revisit triggers', () => {
  assert.match(document, /evaluated, adoption deferred/);
  assert.match(document, /Do not adopt `pgvector` now/);
  assert.match(document, /shared, permitted-use-cleared job corpus/);
  assert.match(document, /measured inadequate on labelled data/);
  assert.match(document, /approved AI constraints/);
});

test('the pgvector evaluation requires a benchmark before any adoption', () => {
  assert.match(document, /Benchmark required before any adoption/);
  assert.match(document, /precision@10/);
  assert.match(document, /Cost per 1,000 jobs embedded/);
  assert.match(document, /Privacy review/);
  assert.match(document, /item 7\.13 stays partial/);
});

test('no pgvector extension, column or index exists in the schema or migrations', () => {
  const schema = read('packages/core/src/schema.ts');
  assert.doesNotMatch(schema, /pgvector|vector\s*\(/i);
  const migrations = readdirSync(join(root, 'migrations')).filter((name) => name.endsWith('.sql'));
  assert.ok(migrations.length > 0, 'migrations should exist');
  for (const name of migrations) {
    assert.doesNotMatch(
      read(join('migrations', name)),
      /create extension[^;]*vector|pgvector/i,
      `${name} must not enable pgvector before the evaluation triggers hold`,
    );
  }
});
