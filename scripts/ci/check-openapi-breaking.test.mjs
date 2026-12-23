import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { diffOpenApi, validateOpenApi } from './check-openapi-breaking.mjs';

const json = (schema) => ({ content: { 'application/json': { schema } } });
const object = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

function baseDoc() {
  return {
    openapi: '3.0.3',
    info: { title: 'CareerScope', version: '3.0.0' },
    paths: {
      '/api/leads': {
        get: {
          parameters: [
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer' } },
          ],
          responses: {
            200: json(
              object({
                items: {
                  type: 'array',
                  items: object({
                    id: { type: 'string', format: 'uuid' },
                    status: { type: 'string', enum: ['saved', 'applied'] },
                  }),
                },
                total: { type: 'integer' },
              }),
            ),
            401: json(object({ error: { type: 'string' } })),
          },
        },
        post: {
          requestBody: {
            required: true,
            ...json(object({ title: { type: 'string' }, note: { type: 'string' } }, ['title'])),
          },
          responses: { 201: json(object({ id: { type: 'string' } })) },
        },
      },
    },
  };
}

const clone = (doc) => JSON.parse(JSON.stringify(doc));
const kinds = (findings) => findings.map((finding) => finding.kind);

test('identical and purely additive contracts pass', () => {
  assert.deepEqual(diffOpenApi(baseDoc(), baseDoc()), []);
  const head = clone(baseDoc());
  head.paths['/api/health'] = {
    get: { responses: { 200: json(object({ ok: { type: 'boolean' } })) } },
  };
  head.paths['/api/leads'].get.responses[200].content['application/json'].schema.properties.extra =
    {
      type: 'string',
    };
  head.paths['/api/leads'].get.parameters.push({
    name: 'cursor',
    in: 'query',
    required: false,
    schema: { type: 'string' },
  });
  head.paths['/api/leads'].post.requestBody.content['application/json'].schema.properties.tag = {
    type: 'string',
  };
  assert.deepEqual(diffOpenApi(baseDoc(), head), []);
});

test('removed path and removed operation are breaking', () => {
  const noPath = clone(baseDoc());
  delete noPath.paths['/api/leads'];
  noPath.paths['/api/other'] = { get: { responses: { 200: json(object({})) } } };
  assert.deepEqual(kinds(diffOpenApi(baseDoc(), noPath)), ['removed-path']);

  const noOperation = clone(baseDoc());
  delete noOperation.paths['/api/leads'].post;
  assert.deepEqual(kinds(diffOpenApi(baseDoc(), noOperation)), ['removed-operation']);
});

test('removed response status and removed response property are breaking', () => {
  const head = clone(baseDoc());
  delete head.paths['/api/leads'].get.responses[401];
  const schema = head.paths['/api/leads'].get.responses[200].content['application/json'].schema;
  delete schema.properties.total;
  schema.required = schema.required.filter((name) => name !== 'total');
  delete schema.properties.items.items.properties.status;
  schema.properties.items.items.required = ['id'];
  const findings = diffOpenApi(baseDoc(), head);
  assert.deepEqual(kinds(findings).sort(), [
    'removed-response-property',
    'removed-response-property',
    'removed-response-status',
  ]);
  assert.ok(findings.some((finding) => finding.location.endsWith('response 200.items[].status')));
});

test('removed request property and added required request property are breaking', () => {
  const head = clone(baseDoc());
  const schema = head.paths['/api/leads'].post.requestBody.content['application/json'].schema;
  delete schema.properties.note;
  schema.properties.company = { type: 'string' };
  schema.required = ['title', 'company'];
  assert.deepEqual(kinds(diffOpenApi(baseDoc(), head)).sort(), [
    'added-required-request-property',
    'removed-request-property',
  ]);

  const becameRequired = clone(baseDoc());
  becameRequired.paths['/api/leads'].post.requestBody.content['application/json'].schema.required =
    ['title', 'note'];
  assert.deepEqual(kinds(diffOpenApi(baseDoc(), becameRequired)), [
    'added-required-request-property',
  ]);
});

test('property type change and removed enum value are breaking', () => {
  const head = clone(baseDoc());
  const item =
    head.paths['/api/leads'].get.responses[200].content['application/json'].schema.properties.items
      .items;
  item.properties.id = { type: 'integer' };
  item.properties.status.enum = ['saved'];
  // Replacing {type: string, format: uuid} with {type: integer} also drops
  // the format, which is reported in its own right.
  assert.deepEqual(kinds(diffOpenApi(baseDoc(), head)).sort(), [
    'format-removed',
    'property-type-change',
    'removed-enum-value',
  ]);
});

test('newly required and removed parameters are breaking', () => {
  const required = clone(baseDoc());
  required.paths['/api/leads'].get.parameters[0].required = true;
  assert.deepEqual(kinds(diffOpenApi(baseDoc(), required)), ['newly-required-parameter']);

  const added = clone(baseDoc());
  added.paths['/api/leads'].get.parameters.push({
    name: 'owner',
    in: 'query',
    required: true,
    schema: { type: 'string' },
  });
  assert.deepEqual(kinds(diffOpenApi(baseDoc(), added)), ['newly-required-parameter']);

  const removed = clone(baseDoc());
  removed.paths['/api/leads'].get.parameters = [];
  assert.deepEqual(kinds(diffOpenApi(baseDoc(), removed)), ['removed-parameter']);
});

test('response property becoming optional and newly nullable are breaking', () => {
  const head = clone(baseDoc());
  const schema = head.paths['/api/leads'].get.responses[200].content['application/json'].schema;
  schema.required = ['items'];
  schema.properties.total = { type: 'integer', nullable: true };
  assert.deepEqual(kinds(diffOpenApi(baseDoc(), head)).sort(), [
    'nullable-added',
    'response-property-became-optional',
  ]);
});

test('$ref schemas are resolved inside each document', () => {
  const base = baseDoc();
  base.components = { schemas: { Lead: object({ id: { type: 'string' } }) } };
  base.paths['/api/leads'].post.responses[201] = json({ $ref: '#/components/schemas/Lead' });
  const head = clone(base);
  head.components.schemas.Lead = object({ leadId: { type: 'string' } });
  assert.deepEqual(kinds(diffOpenApi(base, head)), ['removed-response-property']);
});

test('findings are deterministic and sorted', () => {
  const head = clone(baseDoc());
  delete head.paths['/api/leads'].post;
  delete head.paths['/api/leads'].get.responses[401];
  const first = diffOpenApi(baseDoc(), head);
  assert.deepEqual(first, diffOpenApi(baseDoc(), head));
  const locations = first.map((finding) => finding.location);
  assert.deepEqual(locations, [...locations].sort());
});

test('validateOpenApi fails closed on unusable documents', () => {
  assert.throws(() => validateOpenApi(null, 'base'), /must be a JSON object/);
  assert.throws(() => validateOpenApi({ paths: {} }, 'base'), /missing "openapi"/);
  assert.throws(() => validateOpenApi({ openapi: '3.0.3', paths: {} }, 'head'), /no paths/);
  assert.throws(
    () => validateOpenApi({ openapi: '3.0.3', paths: { '/x': {} } }, 'head'),
    /no operations/,
  );
  assert.throws(() => diffOpenApi(baseDoc(), { openapi: '3.0.3', paths: {} }), /head: .*no paths/);
});

test('CLI exits 0 additive, 1 breaking, and fails closed on bad input', () => {
  const dir = mkdtempSync(join(tmpdir(), 'openapi-breaking-'));
  const script = new URL('./check-openapi-breaking.mjs', import.meta.url).pathname;
  const write = (name, content) => {
    const path = join(dir, name);
    writeFileSync(path, content);
    return path;
  };
  const base = write('base.json', JSON.stringify(baseDoc()));
  const additive = clone(baseDoc());
  additive.paths['/api/health'] = { get: { responses: { 200: json(object({})) } } };
  const headOk = write('head-ok.json', JSON.stringify(additive));
  const breaking = clone(baseDoc());
  delete breaking.paths['/api/leads'].post;
  const headBreaking = write('head-breaking.json', JSON.stringify(breaking));
  const invalid = write('invalid.json', '{not json');
  const empty = write('empty.json', JSON.stringify({ openapi: '3.0.3', paths: {} }));

  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  const ok = run(['--base', base, '--head', headOk]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /no breaking changes/);

  const bad = run(['--base', base, '--head', headBreaking]);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /BREAKING: 1 breaking change/);
  assert.match(bad.stderr, /removed-operation/);

  for (const args of [
    ['--base', join(dir, 'missing.json'), '--head', headOk],
    ['--base', base, '--head', invalid],
    ['--base', base, '--head', empty],
    ['--base', base],
    ['--base', base, '--head', headOk, '--bogus'],
  ]) {
    const result = run(args);
    assert.equal(result.status, 1, JSON.stringify(args));
    assert.match(result.stderr, /^FAIL /);
    assert.doesNotMatch(result.stdout, /no breaking changes/);
  }
});

test('widening a response or narrowing a request is breaking, not only changing it', () => {
  const widened = clone(baseDoc());
  const item =
    widened.paths['/api/leads'].get.responses[200].content['application/json'].schema.properties
      .items.items;
  delete item.properties.id.type;
  delete item.properties.id.format;
  delete item.properties.status.enum;
  assert.deepEqual(kinds(diffOpenApi(baseDoc(), widened)).sort(), [
    'enum-removed',
    'format-removed',
    'type-removed',
  ]);

  const narrowed = clone(baseDoc());
  const title =
    narrowed.paths['/api/leads'].post.requestBody.content['application/json'].schema.properties
      .title;
  title.maxLength = 10;
  title.enum = ['a', 'b'];
  assert.deepEqual(kinds(diffOpenApi(baseDoc(), narrowed)).sort(), [
    'enum-added',
    'schema-constraint-change',
  ]);

  // The safe directions stay clean: loosening a request, tightening a response.
  const safeBase = clone(baseDoc());
  safeBase.paths['/api/leads'].post.requestBody.content[
    'application/json'
  ].schema.properties.title.maxLength = 10;
  assert.deepEqual(diffOpenApi(safeBase, baseDoc()), []);
});

test('removed media type and added security requirement are breaking', () => {
  const base = clone(baseDoc());
  base.paths['/api/leads'].get.responses[200].content['text/plain'] = {
    schema: { type: 'string' },
  };
  const head = clone(base);
  delete head.paths['/api/leads'].get.responses[200].content['application/json'];
  assert.deepEqual(kinds(diffOpenApi(base, head)), ['removed-media-type']);

  const secured = clone(baseDoc());
  secured.paths['/api/leads'].get.security = [{ bearerAuth: [] }];
  assert.deepEqual(kinds(diffOpenApi(baseDoc(), secured)), ['security-added']);
});
