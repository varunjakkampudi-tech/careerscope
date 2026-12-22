import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appRoutePatterns,
  assertVisualCoverage,
  knownUnbaselinedRoutes,
  knownUnbaselinedStates,
} from './visual-coverage.js';

const appFiles = [
  'page.tsx',
  'sign-in/page.tsx',
  '(app)/dashboard/page.tsx',
  'resources/[slug]/page.tsx',
  'resources/guide/page.tsx',
  'error.tsx',
  'loading.tsx',
  'not-found.tsx',
  'layout.tsx',
];

const screens = [
  { name: 'public-home-mobile', path: '/' },
  { name: 'sign-in-mobile', path: '/sign-in' },
  { name: 'sign-in-expired-mobile', path: '/sign-in?expired=1' },
  { name: 'dashboard-mobile', path: '/dashboard' },
  { name: 'public-resources-how-matching-works-mobile', path: '/resources/how-matching-works' },
  { name: 'public-resources-guide-mobile', path: '/resources/guide?slug=sample-published-guide' },
];
const baselineNames = screens.map((screen) => screen.name);

test('route patterns strip groups and keep dynamic segments', () => {
  assert.deepEqual(appRoutePatterns(appFiles), [
    '/',
    '/dashboard',
    '/resources/[slug]',
    '/resources/guide',
    '/sign-in',
  ]);
});

test('coverage passes when routes, screens and twins agree', () => {
  const summary = assertVisualCoverage({
    screens,
    baselineNames,
    appFiles,
    updating: false,
  });
  assert.equal(summary.screens, screens.length);
  assert.equal(summary.coveredRoutePatterns, 5);
  assert.equal(summary.knownRouteGaps, knownUnbaselinedRoutes.length);
  assert.equal(summary.knownStateGaps, knownUnbaselinedStates.length);
  // Both recorded gaps are closed: the published-guide shell and the
  // route error boundary carry baselines, so neither list may regrow
  // without a deliberate, reviewed entry.
  assert.deepEqual(knownUnbaselinedRoutes, []);
  assert.deepEqual(knownUnbaselinedStates, []);
});

test('a new app route with no baseline and no recorded gap fails', () => {
  assert.throws(
    () =>
      assertVisualCoverage({
        screens,
        baselineNames,
        appFiles: [...appFiles, 'pricing/page.tsx'],
        updating: false,
      }),
    /\/pricing/,
  );
});

test('duplicate screen names, orphan twins and missing twins fail', () => {
  assert.throws(
    () =>
      assertVisualCoverage({
        screens: [...screens, { name: 'public-home-mobile', path: '/' }],
        baselineNames,
        appFiles,
        updating: false,
      }),
    /duplicate/,
  );
  assert.throws(
    () =>
      assertVisualCoverage({
        screens,
        baselineNames: [...baselineNames, 'stale-screen-mobile'],
        appFiles,
        updating: true,
      }),
    /orphan/,
  );
  assert.throws(
    () =>
      assertVisualCoverage({
        screens,
        baselineNames: baselineNames.slice(1),
        appFiles,
        updating: false,
      }),
    /no baseline twin/,
  );
  // First-time baselining is the one tolerated missing-twin case.
  assert.doesNotThrow(() =>
    assertVisualCoverage({
      screens,
      baselineNames: baselineNames.slice(1),
      appFiles,
      updating: true,
    }),
  );
});

test('a recorded gap that becomes covered must be removed', () => {
  const gap = {
    id: '/resources/guide',
    reason: 'recorded for this test',
    nextStep: 'remove the entry',
  };
  assert.throws(
    () =>
      assertVisualCoverage({
        screens,
        baselineNames,
        appFiles,
        updating: false,
        knownRouteGaps: [gap],
      }),
    /now baselined/,
  );
  // A gap whose route disappears is stale and must also be removed.
  assert.throws(
    () =>
      assertVisualCoverage({
        screens,
        baselineNames,
        appFiles,
        updating: false,
        knownRouteGaps: [{ ...gap, id: '/pricing' }],
      }),
    /no longer matches an app route/,
  );
  // Without the guide screen the route is uncovered and fails closed:
  // the closed gap cannot silently reopen.
  const withoutGuide = screens.filter((screen) => screen.name !== 'public-resources-guide-mobile');
  assert.throws(
    () =>
      assertVisualCoverage({
        screens: withoutGuide,
        baselineNames: withoutGuide.map((screen) => screen.name),
        appFiles,
        updating: false,
      }),
    /\/resources\/guide/,
  );
});
