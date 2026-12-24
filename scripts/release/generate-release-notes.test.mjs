import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildReleaseNotes, extractSection } from './generate-release-notes.mjs';

const CHANGELOG = `# Changelog

## [Unreleased]

### Added

- Unreleased thing.

## [3.0.0] - 2026-12-20

### Added

- First release thing.

### Fixed

- A fix.
`;

const traceability = (statuses) => ({
  items: statuses.map((currentStatus) => ({ currentStatus })),
});

test('extractSection returns only the requested section body', () => {
  assert.equal(extractSection(CHANGELOG, 'Unreleased'), '### Added\n\n- Unreleased thing.');
  assert.match(extractSection(CHANGELOG, 'v3.0.0'), /First release thing/);
  assert.doesNotMatch(extractSection(CHANGELOG, '3.0.0'), /Unreleased thing/);
  assert.equal(extractSection(CHANGELOG, '9.9.9'), null);
});

test('buildReleaseNotes prepends title/date and appends honest counts', () => {
  const notes = buildReleaseNotes({
    changelog: CHANGELOG,
    traceability: traceability(['verified', 'verified', 'partial', 'gated']),
    version: '3.0.0',
    date: '2026-12-20',
  });
  assert.match(notes, /^# CareerScope 3\.0\.0 release notes\n\nDate: 2026-12-20\n/);
  assert.match(notes, /- First release thing\./);
  assert.match(notes, /Verified: 2\/4 \(50%\)/);
  assert.match(notes, /Partial: 1 · Gated: 1 · Not started: 0/);
  assert.match(notes, /NOT READY/);
  assert.match(notes, /Registration stays closed/);
});

test('buildReleaseNotes says READY only when everything is verified', () => {
  const notes = buildReleaseNotes({
    changelog: CHANGELOG,
    traceability: traceability(['verified', 'verified']),
    date: '2026-12-20',
  });
  assert.match(notes, /^# CareerScope Unreleased release notes/);
  assert.match(notes, /READY: all traceability items verified/);
  assert.doesNotMatch(notes, /NOT READY/);
});

test('buildReleaseNotes fails closed on missing or empty sections and bad dates', () => {
  const base = {
    changelog: CHANGELOG,
    traceability: traceability(['verified']),
    date: '2026-12-20',
  };
  assert.throws(() => buildReleaseNotes({ ...base, version: '9.9.9' }), /no \[9\.9\.9\] section/);
  assert.throws(
    () =>
      buildReleaseNotes({
        ...base,
        changelog: '## [Unreleased]\n\n### Added\n\n## [1.0.0] - 2026-01-01\n\n- x\n',
      }),
    /has no entries/,
  );
  assert.throws(() => buildReleaseNotes({ ...base, date: '20-12-2026' }), /YYYY-MM-DD/);
  assert.throws(() => buildReleaseNotes({ ...base, traceability: { items: [] } }), /no items/);
});

test('notes for this repo are honest while gated items remain', () => {
  const notes = buildReleaseNotes({
    changelog: readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8'),
    traceability: JSON.parse(
      readFileSync(
        new URL('../../docs/requirements/OWNER-ROADMAP-TRACEABILITY.json', import.meta.url),
        'utf8',
      ),
    ),
    date: '2026-12-20',
  });
  assert.match(notes, /Verified: \d+\/328 \([\d.]+%\)/);
  if (!notes.includes('Verified: 328/328')) assert.match(notes, /NOT READY/);
});
