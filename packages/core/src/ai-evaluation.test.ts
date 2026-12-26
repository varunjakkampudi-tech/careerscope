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

test('a bare count does not support an invented multiplier in any spelling', () => {
  for (const candidate of [
    'Improved report speed 10x',
    'Improved report speed 10×',
    'Improved report speed 10X',
    'Improved report speed 10 x',
    'Improved report speed ×10',
    'Improved report speed x10',
    'Improved report speed 10-fold',
    'Improved report speed 10 times',
    'Improved report speed ten times',
    'Improved report speed tenfold',
    'Improved report speed ten-fold',
    'Improved report speed 10х', // Cyrillic х
    'Improved report speed 10\u200bx', // zero-width joiner
    'Improved report speed, doubling throughput',
  ])
    assert.equal(
      evaluateAiRewrite('improved report speed for 10 reports', candidate).acceptable,
      false,
      candidate,
    );
  // A multiplier on a different number in the source supports nothing here.
  assert.equal(
    evaluateAiRewrite(
      'improved report speed 5x across 10 reports',
      'Improved report speed 10x across 10 reports',
    ).acceptable,
    false,
  );
  // The same multiplier restated in an equivalent form stays acceptable,
  // and a spaced x that starts a compound word is not a multiplier.
  for (const [original, candidate] of [
    ['improved report speed 10x', 'Improved report speed 10 times'],
    ['improved report speed 10 times', 'Improved report speed 10x'],
    ['improved report speed tenfold', 'Improved report speed 10x'],
    ['improved report speed 10x', 'Improved report speed tenfold'],
    ['improved report speed 10x', 'Improved report speed ten times'],
    ['improved report speed twice', 'Improved report speed 2x'],
    ['improved report speed 2x', 'Improved report speed twice'],
    ['improved report speed for 10 reports', 'Improved report speed for 10 x-axis reports'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
});

test('abbreviated and spelled magnitudes need that exact quantity in the source', () => {
  for (const candidate of [
    'Served 10k users',
    'Served 10K users',
    'Served 10m users',
    'Served 10M users',
    'Saved $10k yearly',
    'Served 10 thousand users',
    'Served ten thousand users',
    'Served a thousand users',
    'Served 1k users',
    'Served 10 lakh users',
    'Served 10 million users',
    'Served 2.5k users',
    'Served 1e6 users',
  ])
    assert.equal(evaluateAiRewrite('served 10 users', candidate).acceptable, false, candidate);
  // Plural magnitudes are vague claims: neither a bare count nor the
  // singular form supports them.
  for (const [original, candidate] of [
    ['supported 1000 users', 'Supported thousands of users'],
    ['supported a thousand users', 'Supported thousands of users'],
    ['supported users', 'Supported hundreds of users'],
    ['supported users', 'Supported trillions of users'],
    ['supported 20 services and 5 teams', 'Supported twenty five services'],
    // A supported phrase cannot smuggle a second invented count.
    ['supported 10000 users', 'Supported ten thousand users across ten services'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, false, candidate);
  // The same quantity in an equivalent form stays acceptable.
  for (const [original, candidate] of [
    ['served 10,000 users', 'Served 10k users'],
    ['served 10k users', 'Served 10000 users'],
    ['served 10,000 users', 'Served ten thousand users'],
    ['served ten thousand users', 'Served 10k users'],
    ['served 1000 users', 'Served a thousand users'],
    ['served a thousand users', 'Served 1k users'],
    ['served 1,000,000 users', 'Served 1m users'],
    ['saved $10,000 yearly', 'Saved $10k yearly'],
    ['saved $10k yearly', 'Saved $10,000 yearly'],
    ['served 25 services', 'Served twenty five services'],
    ['served twenty five services', 'Served 25 services'],
    ['served thousands of users', 'Served thousands of users'],
    ['served 100 users', 'Served a hundred users'],
    ['served 2500 users', 'Served 2.5k users'],
    ['served 1000000 users', 'Served ten lakh users'],
    ['served 10 lakh users', 'Served 1m users'],
    ['reduced latency to 10ms', 'Reduced latency to 10ms'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
});

test('ordinal and bound claims need the same claim in the source', () => {
  for (const [original, candidate] of [
    ['ranked 10 in class', 'Ranked 10th in class'],
    ['ranked 21 in class', 'Ranked twenty-first in class'],
    ['served 10 users', 'Served more than 10 users'],
    ['served 10 users', 'Served 10+ users'],
    ['served 10 users', 'Served nearly 10 users'],
    ['cut errors', 'Cut errors by 1/2'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, false, candidate);
  for (const [original, candidate] of [
    ['ranked tenth in class', 'Ranked 10th in class'],
    ['ranked 10th in class', 'Ranked tenth in class'],
    ['ranked twenty-first in class', 'Ranked 21st in class'],
    ['served more than 10 users', 'Served over 10 users'],
    ['served at least 10 users', 'Served 10+ users'],
    ['served 10+ users', 'Served at least 10 users'],
    ['served about 10 users', 'Served around 10 users'],
    ['cut errors by half', 'Cut errors by 1/2'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
});
