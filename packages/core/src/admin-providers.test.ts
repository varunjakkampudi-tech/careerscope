import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAdminProviders, type AdminProviderInput } from './admin-providers.js';

const inputs: AdminProviderInput[] = [
  {
    source: 'greenhouse',
    label: 'Greenhouse',
    kind: 'ats',
    launchCandidate: true,
    permitted: false,
    implemented: true,
    credentialNames: [],
    credentialConfigured: null,
  },
  {
    source: 'lever',
    label: 'Lever',
    kind: 'ats',
    launchCandidate: true,
    permitted: true,
    implemented: true,
    credentialNames: [],
    credentialConfigured: null,
  },
  {
    source: 'adzuna',
    label: 'Adzuna',
    kind: 'api',
    launchCandidate: false,
    permitted: false,
    implemented: true,
    credentialNames: ['ADZUNA_APP_ID', 'ADZUNA_APP_KEY'],
    credentialConfigured: true,
  },
  {
    source: 'jooble',
    label: 'Jooble',
    kind: 'api',
    launchCandidate: false,
    permitted: false,
    implemented: true,
    credentialNames: ['JOOBLE_API_KEY'],
    credentialConfigured: false,
  },
  {
    source: 'foundit',
    label: 'Foundit',
    kind: 'scrape',
    launchCandidate: false,
    permitted: false,
    implemented: false,
    credentialNames: [],
    credentialConfigured: null,
  },
];

test('admin providers aggregate registry state read-only (16.13)', () => {
  const result = buildAdminProviders(inputs);
  const bySource = new Map(result.providers.map((provider) => [provider.source, provider]));
  // Launch candidate without permitted-use evidence stays disabled (B-06).
  assert.equal(bySource.get('greenhouse')?.permittedUse, 'not-permitted');
  assert.equal(bySource.get('greenhouse')?.enabled, false);
  assert.equal(bySource.get('greenhouse')?.activationState, 'blocked-permitted-use');
  // Only a permitted, implemented launch candidate is enabled.
  assert.equal(bySource.get('lever')?.enabled, true);
  assert.equal(bySource.get('lever')?.activationState, 'enabled');
  // A configured credential never activates a non-launch source.
  assert.equal(bySource.get('adzuna')?.permittedUse, 'not-launch-candidate');
  assert.equal(bySource.get('adzuna')?.enabled, false);
  assert.equal(bySource.get('adzuna')?.credential.configured, true);
  assert.deepEqual(bySource.get('adzuna')?.credential.names, ['ADZUNA_APP_ID', 'ADZUNA_APP_KEY']);
  assert.equal(bySource.get('jooble')?.credential.configured, false);
  // No credential required: configured is null, not a guessed boolean.
  assert.equal(bySource.get('greenhouse')?.credential.required, false);
  assert.equal(bySource.get('greenhouse')?.credential.configured, null);
  // Unimplemented vocabulary source is named as such.
  assert.equal(bySource.get('foundit')?.implemented, false);
  assert.match(bySource.get('foundit')!.note, /no provider implementation/);
  // Health is explicit unknown and nothing is mutable from this view.
  assert.ok(result.providers.every((provider) => provider.health === 'unknown'));
  assert.ok(result.providers.every((provider) => provider.mutable === false));
  assert.equal(result.gate, 'B-06');
  assert.deepEqual(result.summary, {
    total: 5,
    launchCandidates: 2,
    permitted: 1,
    enabled: 1,
    credentialRequired: 2,
    credentialConfigured: 1,
    healthUnknown: 5,
  });
  assert.ok(result.unknowns.some((unknown) => unknown.includes('Provider health')));
});

test('credential values can never appear in the admin provider view (16.13)', () => {
  const result = buildAdminProviders(inputs);
  const serialized = JSON.stringify(result);
  assert.ok(!serialized.includes('secret'));
  for (const provider of result.providers) {
    assert.ok(
      provider.credential.configured === null ||
        typeof provider.credential.configured === 'boolean',
    );
  }
});
