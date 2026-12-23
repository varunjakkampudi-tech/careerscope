import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { appRoutePatterns } from './visual-coverage.js';
import {
  buildVisualReport,
  defaultChannelTolerance,
  defaultMaxChangedRatio,
  diffPercent,
  parseDesignMaxDiffPercent,
  parseVisualThresholds,
  validateMasks,
  visualReportFailed,
  visualReportMarkdown,
  type VisualScreenResult,
} from './visual-report.js';
import {
  designReferences,
  stitchRoutes,
  stitchStates,
  stitchViewports,
} from './visual-stitch-matrix.js';

test('threshold defaults are the historical gate, overrides are explicit', () => {
  const defaults = parseVisualThresholds({});
  assert.equal(defaults.channelTolerance, defaultChannelTolerance);
  assert.equal(defaults.maxChangedRatio, defaultMaxChangedRatio);
  assert.equal(defaults.maxDiffPercent, 0.05);

  const tightened = parseVisualThresholds({
    VISUAL_MAX_DIFF_PCT: '0.01',
    VISUAL_CHANNEL_TOLERANCE: '4',
  });
  assert.equal(tightened.maxChangedRatio, 0.0001);
  assert.equal(tightened.channelTolerance, 4);

  // Percent wins over ratio when both are set; neither may be nonsense.
  assert.equal(
    parseVisualThresholds({ VISUAL_MAX_DIFF_PCT: '1', VISUAL_MAX_CHANGED_RATIO: '0.5' })
      .maxChangedRatio,
    0.01,
  );
  assert.throws(() => parseVisualThresholds({ VISUAL_MAX_DIFF_PCT: '101' }), /invalid/);
  assert.throws(() => parseVisualThresholds({ VISUAL_CHANNEL_TOLERANCE: 'soon' }), /invalid/);
});

test('design gate is report-only until a percentage is set', () => {
  assert.equal(parseDesignMaxDiffPercent({}), undefined);
  assert.equal(parseDesignMaxDiffPercent({ VISUAL_DESIGN_MAX_DIFF_PCT: '2.5' }), 2.5);
  assert.throws(() => parseDesignMaxDiffPercent({ VISUAL_DESIGN_MAX_DIFF_PCT: '-1' }), /invalid/);
});

test('diff percent is measured, rounded, and null when nothing compared', () => {
  assert.equal(diffPercent(0, 1000), 0);
  assert.equal(diffPercent(25, 1000), 2.5);
  assert.equal(diffPercent(1, 3), 33.333);
  assert.equal(diffPercent(5, 0), null);
});

test('masks need reasons, must fit the frame, and stay bounded', () => {
  const frame = { width: 100, height: 100 };
  assert.equal(
    validateMasks([{ x: 0, y: 0, width: 10, height: 10, reason: 'dummy data' }], frame, 'x'),
    0.01,
  );
  assert.throws(
    () => validateMasks([{ x: 0, y: 0, width: 10, height: 10, reason: ' ' }], frame, 'x'),
    /without a reason/,
  );
  assert.throws(
    () => validateMasks([{ x: 95, y: 0, width: 10, height: 10, reason: 'dummy' }], frame, 'x'),
    /leaves the/,
  );
  assert.throws(
    () => validateMasks([{ x: 0, y: 0, width: 100, height: 50, reason: 'dummy' }], frame, 'x'),
    /over the/,
  );
});

function result(overrides: Partial<VisualScreenResult>): VisualScreenResult {
  return {
    name: 'stitch-landing-1440',
    route: '/',
    viewport: 'desktop',
    width: 1440,
    height: 900,
    state: 'settled',
    status: 'pass',
    diffPercent: 0,
    changedPixels: 0,
    totalPixels: 1000,
    baseline: 'visual-baselines-stitch/stitch-landing-1440.png',
    ...overrides,
  };
}

test('report summary counts every status and never hides a failure', () => {
  const report = buildVisualReport({
    generatedAt: '2026-12-23T00:00:00.000Z',
    regime: 'stitch-core',
    baseUrl: 'http://127.0.0.1:5280',
    thresholds: parseVisualThresholds({}),
    designMaxDiffPercent: undefined,
    results: [
      result({}),
      result({ name: 'a', status: 'missing-baseline', diffPercent: null }),
      result({
        name: 'b',
        design: {
          reference: 'landing-desktop',
          status: 'reported',
          diffPercent: 42.5,
          changedPixels: 425,
          comparedPixels: 1000,
          maskedPercent: 9.1,
          heightDeltaPx: -120,
          masks: [],
          note: 'dummy data masked',
        },
      }),
    ],
  });
  assert.equal(report.summary.screens, 3);
  assert.equal(report.summary.pass, 2);
  assert.equal(report.summary.missingBaseline, 1);
  assert.equal(report.summary.designCompared, 1);
  assert.equal(report.thresholds.designMaxDiffPercent, null);
  // Missing baselines are reported, not passed: they fail only when required.
  assert.equal(visualReportFailed(report, false), false);
  assert.equal(visualReportFailed(report, true), true);

  const markdown = visualReportMarkdown(report);
  assert.match(markdown, /stitch-landing-1440/);
  assert.match(markdown, /42\.500%/);
  assert.match(markdown, /report-only/);
});

test('diff, size, error and gated design failures fail the run', () => {
  const base = {
    generatedAt: '2026-12-23T00:00:00.000Z',
    regime: 'standard',
    baseUrl: 'http://127.0.0.1:5280',
    thresholds: parseVisualThresholds({}),
    designMaxDiffPercent: 1,
  };
  for (const status of ['fail', 'size-mismatch', 'error'] as const) {
    const report = buildVisualReport({ ...base, results: [result({ status })] });
    assert.equal(visualReportFailed(report, false), true, status);
  }
  const designFail = buildVisualReport({
    ...base,
    results: [
      result({
        design: {
          reference: 'dashboard-desktop',
          status: 'fail',
          diffPercent: 9,
          changedPixels: 90,
          comparedPixels: 1000,
          maskedPercent: 12,
          heightDeltaPx: -276,
          masks: [],
          note: '',
        },
      }),
    ],
  });
  assert.equal(visualReportFailed(designFail, false), true);
});

test('stitch matrix covers every app route at 1440, 768 and 390', () => {
  assert.deepEqual(
    stitchViewports.map((viewport) => viewport.width),
    [1440, 768, 390],
  );
  const appFiles = readdirSync(fileURLToPath(new URL('../../apps/web/src/app/', import.meta.url)), {
    recursive: true,
  }).map((file) => String(file).split('\\').join('/'));
  const patterns = appRoutePatterns(appFiles);
  assert.deepEqual(
    stitchRoutes.map((route) => route.routePattern).sort(),
    patterns,
    'every app route pattern has exactly one stitch matrix row',
  );
  // The states the harness can force are all present.
  const states = new Set(stitchStates.map((state) => state.state));
  for (const required of ['loading', 'empty', 'error', '404', 'success', 'validation', 'modal']) {
    assert.ok(states.has(required), `missing ${required} state row`);
  }
});

test('design references exist as twins with bounded, reasoned masks', () => {
  const dir = fileURLToPath(new URL('./visual-design-reference/', import.meta.url));
  assert.deepEqual(designReferences.map((reference) => reference.name).sort(), [
    'dashboard-desktop',
    'dashboard-mobile',
    'landing-desktop',
  ]);
  for (const reference of designReferences) {
    assert.ok(existsSync(`${dir}${reference.name}.png.b64`), `${reference.name} twin missing`);
    const maskedRatio = validateMasks(
      reference.masks,
      { width: reference.width, height: reference.height },
      reference.name,
    );
    assert.ok(maskedRatio > 0, `${reference.name} masks nothing`);
    assert.ok(maskedRatio <= 0.4, `${reference.name} masks too much`);
  }
  // Landing and dashboard rows point at the references that exist.
  for (const route of stitchRoutes) {
    for (const name of Object.values(route.designReference ?? {})) {
      assert.ok(
        designReferences.some((reference) => reference.name === name),
        `${route.slug} points at unknown reference ${name}`,
      );
    }
  }
});
