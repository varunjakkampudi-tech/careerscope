import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// Stage 01 (S1-F015): every push to main or develop (and legacy dev until it is
// deleted) runs browser acceptance on Chromium, Firefox and WebKit.
// These checks read the workflow text, so a later edit that narrows a push back to Chromium fails the gate.
const workflow = readFileSync(
  fileURLToPath(new URL('../../.github/workflows/ci.yml', import.meta.url)),
  'utf8',
);

test('the browser engine for non-manual runs, including every push, is all three engines', () => {
  assert.match(
    workflow,
    /CAREERSCOPE_UI_BROWSER:\s*>-\s*\n\s*\$\{\{ github\.event_name != 'workflow_dispatch' && 'all' \|\|/,
  );
});

test('the browser acceptance step runs on pushes to main, develop and legacy dev', () => {
  const step = workflow.slice(
    workflow.indexOf('name: Run browser, axe accessibility'),
    workflow.indexOf('run: npm run test:ui'),
  );
  assert.match(step, /github\.ref == 'refs\/heads\/dev'/);
  assert.match(step, /github\.ref == 'refs\/heads\/main'/);
  assert.match(step, /github\.ref == 'refs\/heads\/develop'/);
});

test('the Playwright install step installs all engines for the same events', () => {
  const step = workflow.slice(
    workflow.indexOf('name: Install selected Playwright browser'),
    workflow.indexOf('name: Run browser, axe accessibility'),
  );
  assert.match(step, /github\.ref == 'refs\/heads\/dev'/);
  assert.match(step, /npx playwright install --with-deps\n/);
  assert.match(step, /if \[ "\$CAREERSCOPE_UI_BROWSER" = all \]/);
});

// Journey coverage (20.05, 20.12): the browser suite is one long file, so a
// deleted or reordered segment would otherwise only surface as a missing
// acceptance claim. These ordered markers pin each journey's steps in
// sequence; removing or reordering a step fails this unit gate before CI
// spends a browser run. They prove presence and order only — execution
// evidence still comes from the exact-head browser run itself.
const checkUi = readFileSync(
  fileURLToPath(new URL('../tests/check-ui.ts', import.meta.url)),
  'utf8',
);

function assertOrderedMarkers(label, markers) {
  let cursor = -1;
  for (const marker of markers) {
    const index = checkUi.indexOf(marker, cursor + 1);
    assert.notEqual(index, -1, `${label} journey is missing or reordered at: ${marker}`);
    cursor = index;
  }
}

test('application to interview to outcome journey keeps every step in order (20.05)', () => {
  assertOrderedMarkers('20.05', [
    "savedJob.getByRole('button', { name: 'Save Job', exact: true }).click()",
    "evidenceForm.getByRole('button', { name: 'Record I applied', exact: true }).click()",
    "interviewForm.getByRole('button', { name: 'Save round' }).click()",
    "editInterviewForm.getByLabel('Status').selectOption('completed')",
    'declining the outcome confirmation must not change the status',
    "applicationDetails.getByRole('combobox', { name: 'Status' }).selectOption('offer')",
    "page.getByRole('link', { name: 'Export applications CSV' }).click()",
    'applications CSV must not expose internal ids',
  ]);
});

test('error and failure journeys keep every recovery segment (20.12)', () => {
  for (const marker of [
    'Error/failure journey (20.12)',
    'Signed-in error journey (20.12)',
    'Signed-in mutation-failure journey (20.12)',
    'Interview-create failure journey (20.12)',
    'a failed interview save must keep the typed notes for retry',
    'a failed interview save must not create a round',
    'failed dashboard reads must not render as an empty state',
    'failed mark-as-read must keep the notification unread',
    'expired session must not keep private dashboard content mounted',
  ])
    assert.ok(checkUi.includes(marker), `20.12 journey segment missing: ${marker}`);
});
