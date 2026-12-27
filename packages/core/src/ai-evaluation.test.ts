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

test('multiplier and ordinal claims bind to their subject and occurrence', () => {
  // Same value, different subject: swapped, transferred and duplicated
  // claims reject even though every value is present in the source.
  for (const [original, candidate] of [
    [
      'improved API speed 2x, improved dashboard speed 3x',
      'Improved API speed 3x, improved dashboard speed 2x',
    ],
    [
      'doubled API throughput, tripled report throughput',
      'Tripled API throughput, doubled report throughput',
    ],
    [
      'improved API speed more than 2x, improved dashboard speed more than 3x',
      'Improved API speed more than 3x, improved dashboard speed more than 2x',
    ],
    [
      'ranked 1st in hackathon, ranked 2nd in coding contest',
      'Ranked 2nd in hackathon, ranked 1st in coding contest',
    ],
    ['improved API speed 2x', 'Improved revenue 2x'],
    ['improved API speed 2x', 'Improved API reliability 2x'],
    ['doubled API throughput', 'Doubled revenue'],
    ['improved API speed 2x', 'Improved revenue to double'],
    ['halved API latency', 'Cut revenue by half'],
    ['ranked 1st in hackathon', 'Ranked 1st in class'],
    ['launched first API', 'Launched first dashboard'],
    // Multiplicity: one source occurrence supports one candidate claim.
    ['improved API speed 2x', 'Improved API speed 2x and dashboard speed 2x'],
    ['improved API speed 2x', 'Improved API and dashboard speed 2x'],
    ['doubled API throughput', 'Doubled API throughput and revenue'],
    ['ranked 1st in hackathon', 'Ranked 1st in hackathon and 1st in coding contest'],
    ['ranked 1st in hackathon', 'Finished first in hackathon and quiz'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, false, candidate);
  // Correct pairing, equivalent forms, dropped/subset subjects,
  // coordinated source subjects and same-subject restatement accept.
  for (const [original, candidate] of [
    [
      'improved API speed 2x, improved dashboard speed 3x',
      'Improved dashboard speed 3x, improved API speed 2x',
    ],
    ['improved API speed 2x', 'Improved API speed twice'],
    ['ranked 1st in hackathon', 'Ranked first place in hackathon'],
    ['improved API speed 2x', 'Improved speed 2x'],
    ['improved API speed 2x', 'Improved API speed, doubling it'],
    ['ranked 1st in hackathon', 'Ranked 1st'],
    ['improved API and dashboard speed 2x', 'Improved API speed 2x and dashboard speed 2x'],
    ['ranked 1st in hackathon and quiz', 'Ranked 1st in hackathon and 1st in quiz'],
    ['improved API speed 2x', 'Improved API speed 2x, a 2x improvement in API speed'],
    ['improved API response speed 2x', 'Improved API responses 2x'],
    ['improved API speed 2x', 'Improved backend API speed 2x'],
    ['launched first API', 'Launched API first'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
});

test('percent and currency claims bind to their subject and occurrence', () => {
  // Transfer, multiplicity, coordination, bound and elliptical/range
  // reuse reject even though every value is present in the source.
  // Subject synonym rewording also rejects (fail-closed guardrail).
  for (const [original, candidate] of [
    ['cut errors by 40%', 'Cut costs by 40%'],
    ['saved $500 on hosting', 'Saved $500 on support'],
    ['saved USD 500 on hosting', 'Saved USD 500 on support'],
    ['saved Rs 500 on hosting', 'Saved Rs 500 on support'],
    ['cut 40% of errors', 'Cut 40% of costs'],
    ['40% error reduction', '40% cost reduction'],
    ['cut errors 40%', 'Cut errors 40% and costs 40%'],
    ['saved $500 on hosting', 'Saved $500 on hosting and $500 on support'],
    ['cut errors 40%', 'Cut errors and costs 40%'],
    ['revenue up 30%', 'Revenue and profit up 30%'],
    ['saved $500 on hosting', 'Saved $500 on hosting and support'],
    ['cut errors 40%, cut costs 40%', 'Cut errors 40%, cut costs 40%, cut latency 40%'],
    [
      'API latency down 30%, dashboard latency down 10%',
      'API latency down 10%, dashboard latency down 30%',
    ],
    ['cut errors by more than 40%', 'Cut costs by more than 40%'],
    ['saved more than $500 on hosting', 'Saved more than $500 on support'],
    ['errors more than 40%, costs 40%', 'Errors 40%, costs more than 40%'],
    ['errors 40% in January, 20% in February', 'Errors 40% in January, costs 20% in February'],
    ['cut errors from 40% to 20%', 'Cut errors 40% and costs 20%'],
    ['saved $100 to $200 on hosting', 'Saved $100 hosting and $200 support'],
    ['saved $500', 'Saved $500 on hosting and $500 on support'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, false, candidate);
  // Correct pairing, equivalent forms, subset subjects, coordinated
  // source subjects, restatement and a generic source claim accept.
  for (const [original, candidate] of [
    ['cut errors 40%, cut costs 20%', 'Cut costs 20%, cut errors 40%'],
    ['cut errors by 40%', 'Cut errors by forty percent'],
    ['saved $500 on hosting', 'Saved 500 dollars on hosting'],
    ['saved $500 on hosting', 'Saved USD 500 on hosting'],
    ['saved ₹500 on hosting', 'Saved Rs 500 on hosting'],
    ['cut errors 40%', 'Cut errors 40%, a 40% reduction in errors'],
    ['cut API errors 40%', 'Cut errors 40%'],
    ['cut errors and costs 40%', 'Cut errors 40% and costs 40%'],
    ['cut errors and costs 40%', 'Cut costs 40%'],
    ['saved $500 hosting and support', 'Saved $500 on hosting and $500 on support'],
    ['API latency down 30%', 'API latency reduced 30%'],
    ['saved $500 on hosting yearly', 'Saved $500 on hosting'],
    ['saved $500 yearly on hosting', 'Saved $500 annually on hosting'],
    ['saved $500', 'Saved $500 on support'],
    ['cut errors by more than 40%', 'Cut errors by over 40%'],
    ['saved $10k on hosting', 'Saved $10,000 on hosting'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
});

test('dropping a bound or inventing one is a different claim', () => {
  // A bounded source value does not support the exact claim, for
  // percent/currency (subject and multiplicity included) or plain
  // counts; unlisted bound synonyms are bounds, not bare counts.
  for (const [original, candidate] of [
    ['cut errors by up to 40%', 'Cut costs by 40%'],
    ['cut errors by up to 40%', 'Cut errors by 40%'],
    ['cut errors by up to 40%', 'Cut errors 40% and costs 40%'],
    ['saved up to $500 on hosting', 'Saved $500 on hosting and $500 on support'],
    ['served nearly 100 users', 'Served 100 users'],
    ['served less than 100 users', 'Served 100 users'],
    ['served 100 users', 'Served upwards of 100 users'],
    ['served 100 users', 'Served in excess of 100 users'],
    ['served 100 users', 'Served north of 100 users'],
    ['served 100 users', 'Served at minimum 100 users'],
    ['served 100 users', 'Served at most 100 users'],
    ['served 100 users', 'Served roughly 100 users'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, false, candidate);
  for (const [original, candidate] of [
    ['cut errors by up to 40%', 'Cut errors by up to 40%'],
    ['served nearly 100 users', 'Served nearly 100 users'],
    ['served more than 100 users', 'Served upwards of 100 users'],
    ['served at least 100 users', 'Served at minimum 100 users'],
    // An exact occurrence beside a bounded one still supports exact.
    ['served nearly 100 users, served 100 customers', 'Served 100 customers'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
});

test('a date year does not launder into a counted noun', () => {
  for (const [original, candidate] of [
    ['handled tickets in 2023', 'Handled 2023 tickets'],
    ['served users in 2023', 'Served 2023 users'],
    ['in 2023 served 100 users', 'Served 2023 users'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, false, candidate);
  for (const [original, candidate] of [
    ['served 2023 users', 'Served 2023 users'],
    ['users reached 10000', 'Served 10000 users'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
});

test('a supported number does not support a different noun (noun binding)', () => {
  for (const [original, candidate] of [
    // The swap itself: both numbers and both nouns are in the source,
    // but paired the other way round.
    ['led 5 engineers, saved 20 hours', 'Led 20 engineers'],
    ['led 5 engineers, saved 20 hours', 'Saved 5 hours'],
    ['led five engineers, saved twenty hours', 'Led twenty engineers'],
    ['handled 100 tickets, supported 5 teams', 'Supported 100 teams'],
    ['served 10k users, handled 5 services', 'Served 10k services'],
    // A magnitude component does not support the bare count of its noun.
    ['served 10k users', 'Served 10 users'],
    // Percent and currency are units of their own.
    ['cut errors 40%, handled 20 tickets', 'Handled 40 tickets'],
    ['cut errors 40%, handled 20 tickets', 'Cut errors 20%'],
    ['saved $500 budget, 20 hours weekly', 'Saved $20'],
    ['saved 500 dollars, 20 hours weekly', 'Saved 20 dollars'],
    // A bare or dated number does not support a new counted noun.
    ['ranked 10 in class', 'Led 10 engineers'],
    ['joined in 2020, built dashboard', 'Served 2020 users'],
    // Spaced magnitudes and unit letters cannot borrow the noun after them.
    ['served 10 users', 'Served 10 k users'],
    ['served 10 users', 'Served 10 m users'],
    ['served 10 users', 'Served 10 b users'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, false, candidate);
});

test('faithful number rewrites stay acceptable under noun binding', () => {
  for (const [original, candidate] of [
    ['led 5 engineers, saved 20 hours', 'Led 5 engineers, saved 20 hours'],
    // Modifier insertion, synonyms and plural variants restate the pair.
    ['led 5 engineers', 'Led 5 backend developers'],
    ['saved 20 hours', 'Saved 20 hrs'],
    ['built 3 applications', 'Built 3 apps'],
    ['served 10 users daily', 'Served 10 daily users'],
    ['handled 10 tickets', 'Handled 10 support tickets'],
    // The noun may precede the number in the source.
    ['team of 5', 'Worked with 5 people'],
    ['5-member team', 'Worked with 5 people'],
    ['engineers: 5', 'Worked with 5 engineers'],
    // A range binds both ends to its noun.
    ['led 5-10 engineers', 'Led 5 engineers'],
    ['led 5-10 engineers', 'Led 10 engineers'],
    // Spaced magnitude restates the same quantity and noun.
    ['served 10000 users', 'Served 10 k users'],
    ['served 10 k users', 'Served 10000 users'],
    ['served 10k users', 'Served 10 k users'],
    // Percent and currency units restate each other.
    ['cut errors 40% across 5 services', 'Cut errors by 40 percent across 5 services'],
    ['saved $500 yearly', 'Saved 500 dollars yearly'],
    ['reduced latency to 10ms', 'Reduced latency to 10 ms'],
    ['used k-means clustering for 10 segments', 'Used 10 k-means segments'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
});

test('modifiers never launder support for a different head noun', () => {
  for (const [original, candidate] of [
    ['built 5 backend services, led 20 engineers', 'Led 5 backend engineers'],
    ['handled 100 support tickets, led 5 engineers', 'Led 100 support engineers'],
    ['wrote 20 user stories, served 5 customers', 'Served 20 users'],
    ['built 5 service accounts', 'Built 5 services'],
    ['built 3 machine learning models', 'Built 3 machines'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, false, candidate);
  // Trailing adverbs are not the head, and a member/person team counts
  // people, so these faithful restatements still pass.
  for (const [original, candidate] of [
    ['served 10 users daily', 'Served 10 daily users'],
    ['handled 20 tickets weekly', 'Handled 20 tickets'],
    ['5-person team', 'Worked with 5 people'],
    ['led 5 engineers', 'Led 5-member team'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
});

test('a noun before the number is judged when no noun follows it', () => {
  for (const [original, candidate] of [
    ['led 5 engineers, saved 20 hours', 'Led a team of 20'],
    ['led 5 engineers, saved 20 hours', 'Engineers led: 20'],
    ['led 5 engineers, saved 20 hours', 'Team size: 20'],
    ['saved 500 dollars, worked 20 hours', 'Saved 20 $'],
    ['built React dashboard, handled 18 tickets', 'Upgraded React to 18'],
    ['handled 18 tickets, built React dashboard', 'React version 18'],
    // Counting teams is not a team size.
    ['supported 5 teams', 'Worked with a team of 5'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, false, candidate);
  for (const [original, candidate] of [
    ['led 5 engineers', 'Led a team of 5'],
    ['led 5 engineers', 'Led team size 5'],
    ['team size: 5', 'Worked with 5 people'],
    ['user count: 10000', '10000 users'],
    ['ticket volume 200', 'Handled 200 tickets'],
    ['upgraded React version 18', 'Upgraded React to 18'],
    ['upgraded React version 18', 'Upgraded to version 18'],
    ['saved 500 dollars', 'Saved 500 $'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
});

test('percent binding survives punctuation after the sign', () => {
  for (const candidate of ['Cut errors 40%', 'Cut errors 40%.', 'Cut errors (40%)'])
    assert.equal(
      evaluateAiRewrite('cut errors 40%, handled 20 tickets', candidate).acceptable,
      true,
      candidate,
    );
  // The swapped percent is still an invention, punctuation or not.
  assert.equal(
    evaluateAiRewrite('cut errors 40%, handled 20 tickets', 'Cut errors 20%.').acceptable,
    false,
  );
});

test('filler between a candidate number and its noun does not escape binding', () => {
  for (const candidate of [
    'Led 20 or more engineers',
    'Led 20 of the engineers',
    'Led 20 in total engineers',
    'Led (20) engineers',
    'Led 20: engineers',
    'Led 20–engineers',
    'Led 20 [engineers]',
    'Led 20/engineers',
    'Led 20, engineers',
  ])
    assert.equal(
      evaluateAiRewrite('led 5 engineers, saved 20 hours', candidate).acceptable,
      false,
      candidate,
    );
  // The same filler in a faithful rewrite still passes, and an
  // invented trailing bound is a bound claim, not a bare count.
  assert.equal(evaluateAiRewrite('led 20 engineers', 'Led 20 of the engineers').acceptable, true);
  assert.equal(evaluateAiRewrite('led 20 engineers', 'Led 20 or more engineers').acceptable, false);
  assert.equal(
    evaluateAiRewrite('led 20 or more engineers', 'Led at least 20 engineers').acceptable,
    true,
  );
});

test('an unbound source value cannot borrow a noun from another clause', () => {
  for (const [original, candidate] of [
    ['saved 20, improved engineer onboarding, led team', 'Led 20 engineers'],
    ['saved 20, built dashboard for engineers, led team', 'Led 20 engineers'],
    ['saved 20 for engineers, led team', 'Led 20 engineers'],
    // A component of a scaled phrase gets no escape either.
    ['served 10k users, built dashboard for engineers', 'Led 10 engineers'],
    ['led migration, served 10k users, built dashboard for engineers', 'Led 10 engineers'],
    ['served ten thousand users, led migration for engineers', 'Led 10 engineers'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, false, candidate);
  // A head noun in the same clause segment still supports the value.
  assert.equal(evaluateAiRewrite('users reached 10000', 'Served 10000 users').acceptable, true);
  assert.equal(
    evaluateAiRewrite('ticket volume reached 200', 'Handled 200 tickets').acceptable,
    true,
  );
});

test('elliptical and range quantities inherit the head they restate', () => {
  for (const [original, candidate] of [
    ['handled 100 tickets in January, 200 in February', 'Handled 200 tickets'],
    ['increased users 100 to 200', 'Increased to 200 users'],
    ['increased users 100 to 200', 'Increased users from 100 to 200'],
    ['grew users from 100 to 200', 'Served 100 users'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
  // An elliptical candidate count is judged on the inherited head too.
  assert.equal(
    evaluateAiRewrite(
      'handled 100 tickets in January, saved 20 hours in February',
      'Handled 100 tickets in January, 20 in February',
    ).acceptable,
    false,
  );
});

test('long modifier chains and conjunctions still reach the head noun', () => {
  for (const [original, candidate] of [
    ['led 5 engineers', 'Led 5 backend platform reliability software engineers'],
    ['led 5 backend and frontend engineers', 'Led 5 engineers'],
    ['led 5 engineers', 'Led 5 backend and frontend engineers'],
    ['built 5 backend and frontend services', 'Built 5 services'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
  // A conjunction after a plural head does not move the count.
  assert.equal(
    evaluateAiRewrite('led 5 engineers and managers', 'Led 5 managers').acceptable,
    false,
  );
});

test('range direction, subject swaps and case-sensitive units are judged', () => {
  for (const [original, candidate] of [
    ['increased users from 100 to 200', 'Increased users from 200 to 100'],
    ['reduced latency from 200 ms to 100 ms', 'Reduced latency from 100 ms to 200 ms'],
    ['led 5-10 engineers', 'Led 10-5 engineers'],
    ['cut errors 40%, cut costs 20%', 'Cut errors 20%, cut costs 40%'],
    ['API errors 40%, dashboard errors 20%', 'API errors 20%, dashboard errors 40%'],
    [
      'reduced API latency to 10 ms, reduced dashboard latency to 20 ms',
      'Reduced API latency to 20 ms, reduced dashboard latency to 10 ms',
    ],
    [
      'saved 20 hours on reports, saved 5 hours on deploys',
      'Saved 5 hours on reports, saved 20 hours on deploys',
    ],
    ['users grew 100 to 200, tickets grew 5 to 10', 'Users grew 5 to 10, tickets grew 100 to 200'],
    ['supported 20 HR managers, saved time', 'Saved 20 hours'],
    ['saved 20 hours, supported HR team', 'Supported 20 HR'],
    ['mentored 5 MS students', 'Reduced latency to 5 ms'],
    ['built 5G network', 'Handled 5 g of samples'],
    ['laid 10 m of cable', 'Served 10 M users'],
    ['transferred 10 Mb of bandwidth', 'Transferred 10 MB of files'],
    ['led migration of 5 services', 'Led 5 migrations'],
    ['handled onboarding of 20 engineers', 'Handled 20 onboardings'],
    ['user count: 10000', 'Handled 10000 counts'],
    ['lifted 500 pounds of equipment', 'Saved £500'],
    ['saved £500, lifted equipment', 'Lifted 500 pounds of equipment'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, false, candidate);
  for (const [original, candidate] of [
    ['increased users from 100 to 200', 'Increased users to 200 from 100'],
    ['led 5-10 engineers', 'Led between 5 and 10 engineers'],
    ['cut errors 40%, cut costs 20%', 'Cut costs 20%, cut errors 40%'],
    ['cut errors 40%, cut costs 20%', 'Cut errors 40%'],
    ['saved 20 hrs', 'Saved 20 hours'],
    ['led migration of 5 services', 'Led 5-service migration'],
    ['saved 500 pounds yearly', 'Saved £500 yearly'],
    ['saved 20 hours', 'Saved 20 h'],
    ['reduced bundle by 10 mb', 'Reduced bundle by 10 megabytes'],
    ['stored 5 gb of logs', 'Stored 5 gigabytes of logs'],
    ['travelled 10 kilometres', 'Travelled 10 kms'],
    ['worked 6 months', 'Worked 6 mos'],
    ['saved ₹500', 'Saved Rs 500'],
    ['cut errors 40 percent', 'Cut errors 40 pct'],
    ['led 5 engineers', 'Led 5 devs'],
    ['handled 5 am shifts', 'Handled 5 shifts'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
});

test('month abbreviation and full name restate the same date', () => {
  for (const [original, candidate] of [
    ['tested checkout flow in Jan', 'Tested checkout flow in January'],
    ['tested checkout flow in January', 'Tested checkout flow in Jan'],
    ['tested checkout flow in Sept', 'Tested checkout flow in September'],
    ['tested checkout flow in September', 'Tested checkout flow in Sep'],
  ] as const)
    assert.equal(evaluateAiRewrite(original, candidate).acceptable, true, candidate);
  // A different month is still an invented date, in either form.
  for (const candidate of ['Tested checkout flow in February', 'Tested checkout flow in Feb']) {
    const result = evaluateAiRewrite('tested checkout flow in Jan', candidate);
    assert.equal(result.acceptable, false, candidate);
    assert.ok(
      result.findings.some((finding) => finding.code === 'invented-date'),
      candidate,
    );
  }
});
