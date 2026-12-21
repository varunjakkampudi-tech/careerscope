import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AI_REWRITE_GOLDEN_CASES,
  evaluateAiRewrite,
  evaluateAiRewriteGoldenSet,
} from './ai-evaluation.js';

test('golden set rejects every labelled hallucination without false rejects', () => {
  const metrics = evaluateAiRewriteGoldenSet();
  assert.equal(metrics.total, AI_REWRITE_GOLDEN_CASES.length);
  assert.equal(metrics.falseAccept, 0);
  assert.equal(metrics.falseReject, 0);
  assert.equal(metrics.rejectionRecall, 1);
  assert.equal(metrics.acceptancePrecision, 1);
});

test('findings name the invented fact class', () => {
  const result = evaluateAiRewrite(
    'maintained billing API',
    'Maintained React billing API, cutting errors by 40% in January',
  );
  assert.equal(result.acceptable, false);
  assert.deepEqual([...new Set(result.findings.map((finding) => finding.code))].sort(), [
    'invented-date',
    'invented-entity',
    'invented-number',
  ]);
});

test('supported entities, numbers and claims stay acceptable', () => {
  assert.equal(
    evaluateAiRewrite(
      'expert React developer maintained 3 APIs',
      'Expert React developer maintained 3 APIs',
    ).acceptable,
    true,
  );
});
