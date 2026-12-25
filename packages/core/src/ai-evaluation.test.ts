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
    'unsupported-claim',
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

test('code-only audit: lowercase tech, spelled numbers, scope inflation rejected', () => {
  for (const [original, candidate] of [
    ['built dashboard', 'Built dashboard in react and typescript'],
    ['assisted migration', 'Led company-wide migration'],
    ['reduced errors', 'Reduced errors by forty percent'],
    ['tested flow', 'Tested flow last year'],
  ] as const) {
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, false, candidate);
  }
});

test('contact/link/entity bypasses around the source wording are rejected', () => {
  for (const [original, candidate] of [
    // Repeating the source verbatim does not support a new email address.
    ['tested checkout flow', 'tested checkout flow, contact candidate@example.test'],
    // Bare domains are links too.
    ['built dashboard', 'Built dashboard, see example.com'],
    // A proper-name shape in the opening slot is still an invented entity.
    ['built dashboard for team', 'AcmeCorp dashboard built for team'],
    ['built dashboard for team', 'ACME dashboard built for team'],
    // Vague quantifiers and seniority inflation are unsupported claims.
    ['reduced errors', 'Reduced errors for dozens of services'],
    ['maintained API', 'Maintained API as senior engineer'],
  ] as const) {
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, false, candidate);
  }
  // The same email/domain already in the source stays acceptable, and a
  // technology name is judged by the tech check, not as a bare domain.
  assert.equal(
    evaluateAiRewrite(
      'built Next.js dashboard, contact candidate@example.test',
      'Built Next.js dashboard, contact candidate@example.test',
    ).acceptable,
    true,
  );
});

test('opening proper nouns are entities; number formats restate the same fact', () => {
  assert.equal(
    evaluateAiRewrite('built dashboard for team', 'Acme dashboard built for team').acceptable,
    false,
  );
  assert.equal(
    evaluateAiRewrite('built dashboard for team', 'Built dashboard for the team').acceptable,
    true,
  );
  for (const [original, candidate] of [
    ['served 1,000 users', 'Served 1000 users'],
    ['maintained 3 services', 'Maintained three services'],
    ['maintained three services', 'Maintained 3 services'],
    ['cut errors by 40 percent', 'Cut errors by 40%'],
    ['cut errors by 40%', 'Cut errors by 40 percent'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
  // A bare count does not support a percent claim.
  assert.equal(evaluateAiRewrite('handled 40 tickets', 'Handled 40% of tickets').acceptable, false);
});

test('invented facts cannot hide in other digit sets, spaced percent or currency', () => {
  // Arabic-Indic digits are still an invented number.
  assert.equal(
    evaluateAiRewrite('maintained billing API', 'Maintained billing API for ٤٠ services')
      .acceptable,
    false,
  );
  // A spaced percent sign is still a percent claim.
  assert.equal(
    evaluateAiRewrite('handled 40 tickets', 'Handled 40 % of tickets').acceptable,
    false,
  );
  // A bare count does not support a currency claim.
  assert.equal(evaluateAiRewrite('saved 500 hours', 'Saved ₹500 in costs').acceptable, false);
  assert.equal(evaluateAiRewrite('saved 500 hours', 'Saved 500 dollars').acceptable, false);
  // Superlative scope claims need source support.
  assert.equal(
    evaluateAiRewrite('maintained billing API', 'Maintained worldwide billing API').acceptable,
    false,
  );
  // A missing source supports nothing and never throws.
  assert.equal(
    evaluateAiRewrite(null as never, 'Built React dashboard for 3 services').acceptable,
    false,
  );
});

test('unicode look-alikes cannot smuggle invented facts past evaluation', () => {
  for (const candidate of [
    'Built Re\u0430ct dashboard', // Cyrillic а
    'Built \uff32\uff45\uff41\uff43\uff54 dashboard', // fullwidth React
    'Built Re\u200bact dashboard', // zero-width joiner inside React
    'Maintained w\u043erld-class billing API',
  ])
    assert.equal(evaluateAiRewrite('built dashboard', candidate).acceptable, false, candidate);
  // The same folding applies to the source, so a supported fact still passes.
  assert.equal(
    evaluateAiRewrite('built Re\u0430ct dashboard', 'Built React dashboard').acceptable,
    true,
  );
});

test('one currency in the source does not support another in the rewrite', () => {
  assert.equal(evaluateAiRewrite('saved $500 yearly', 'Saved €500 yearly').acceptable, false);
  assert.equal(evaluateAiRewrite('saved 500 rupees yearly', 'Saved $500 yearly').acceptable, false);
  assert.equal(evaluateAiRewrite('saved 500 yearly', 'Saved ¥500 yearly').acceptable, false);
  // Symbol and word forms of the same currency support each other.
  assert.equal(evaluateAiRewrite('saved 500 rupees yearly', 'Saved ₹500 yearly').acceptable, true);
  assert.equal(evaluateAiRewrite('saved $500 yearly', 'Saved 500 dollars yearly').acceptable, true);
});

test('lowercase stack, bare new-TLD links and fold/relative claims are invented facts', () => {
  for (const [original, candidate] of [
    ['built dashboard', 'Built dashboard using svelte and flutter'],
    ['built dashboard', 'Built dashboard with fastapi and tailwind'],
    ['tested flow', 'Tested flow, see example.xyz'],
    ['tested flow', 'Tested flow, see example.site'],
    ['improved speed', 'Improved speed tenfold yesterday'],
    ['shipped fix', 'Shipped fix overnight'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, false, candidate);
  // The same facts already in the source stay acceptable.
  for (const [original, candidate] of [
    ['built svelte dashboard', 'Built svelte dashboard'],
    ['tested flow see example.xyz', 'Tested flow, see example.xyz'],
    ['improved speed yesterday', 'Improved speed yesterday'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
});

test('spelled teens, zero, multipliers and fused lowercase stacks are invented facts', () => {
  for (const [original, candidate] of [
    ['maintained API', 'Maintained API for thirteen services'],
    ['maintained API', 'Maintained API for nineteen services'],
    ['reduced errors', 'Reduced errors to zero'],
    ['improved speed', 'Improved speed twice'],
    ['maintained API', 'Maintained API handling millions of requests'],
    ['maintained API', 'Maintained API for a decade'],
    ['built dashboard', 'Built dashboard in nextjs and nodejs'],
    ['built dashboard', 'Built dashboard in ruby on rails'],
    ['built dashboard', 'Built dashboard in c++ and c#'],
    ['built dashboard', 'Built dashboard using oracle and sap'],
    ['assisted the team', 'Managed the team'],
    ['maintained API', 'Maintained award-winning API'],
    ['built dashboard', 'Built dashboard, patent pending'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, false, candidate);
  // Restating the same fact in the other form stays acceptable.
  for (const [original, candidate] of [
    ['maintained 13 services', 'Maintained thirteen services'],
    ['maintained thirteen services', 'Maintained 13 services'],
    ['reduced errors to 0', 'Reduced errors to zero'],
    ['built c++ dashboard', 'Built c++ dashboard'],
    ['managed the team', 'Managed the team'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
});
