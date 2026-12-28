import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SYSTEM_DESIGN_EXERCISES,
  getSystemDesignExercise,
  reviewSystemDesignAnswer,
} from './system-design.js';
import { draftApplicationAnswer } from './application-answers.js';

test('system-design catalogue is bounded and complete', () => {
  assert.ok(SYSTEM_DESIGN_EXERCISES.length >= 5);
  for (const exercise of SYSTEM_DESIGN_EXERCISES) {
    assert.ok(exercise.prompt.length > 40);
    assert.ok(exercise.structure.length >= 4);
    assert.ok(exercise.rubric.length >= 5);
  }
  assert.equal(getSystemDesignExercise('nope'), null);
});

test('coverage review reports covered and missing sections, never a score', () => {
  const exercise = getSystemDesignExercise('url-shortener')!;
  const review = reviewSystemDesignAnswer(
    exercise,
    'Requirements: 10 million users. API endpoint POST /links. Postgres table with index.',
  );
  assert.ok(review.covered.some((s) => s.id === 'requirements'));
  assert.ok(review.missing.some((s) => s.id === 'reliability'));
  assert.ok(!('score' in review));
  const empty = reviewSystemDesignAnswer(exercise, '   ');
  assert.equal(empty.wordCount, 0);
  assert.equal(empty.covered.length, 0);
});

const facts = {
  targetTitles: ['Frontend Engineer'],
  techStack: ['React', 'TypeScript'],
  yearsOfExperience: 3,
  availabilityStatus: 'notice_period',
  noticePeriodDays: 60,
  location: null,
};

test('answer draft uses only supplied facts', () => {
  const draft = draftApplicationAnswer('why-this-role', facts, {
    title: 'Frontend Engineer',
    company: 'ExampleCo',
  });
  assert.match(draft.draft, /Frontend Engineer/);
  assert.match(draft.draft, /React, TypeScript/);
  assert.deepEqual(draft.missingFacts, []);
});

test('missing facts become confirm placeholders, salary never suggested', () => {
  const draft = draftApplicationAnswer(
    'salary-expectation',
    { ...facts, techStack: [], yearsOfExperience: null },
    {},
  );
  assert.match(draft.draft, /\[confirm: your salary expectation figure\]/);
  assert.ok(!/₹|\$|\d+\s*(lpa|lakh)/i.test(draft.draft));
  assert.ok(draft.missingFacts.includes('job title'));
  const notice = draftApplicationAnswer('notice-period', facts, { title: 'Engineer' });
  assert.match(notice.draft, /60 days/);
});

test('answer draft skills cannot smuggle control characters into the text', () => {
  const draft = draftApplicationAnswer(
    'strengths',
    { ...facts, techStack: ['React\u0000\nTypeScript'] },
    {},
  );
  assert.ok(!/\p{Cc}/u.test(draft.draft));
  assert.match(draft.draft, /React TypeScript/);
});

import {
  BEHAVIORAL_QUESTIONS,
  TECHNICAL_EXERCISES,
  getBehavioralQuestion,
  getTechnicalExercise,
  reviewBehavioralAnswer,
  reviewTechnicalAnswer,
} from './interview-preparation.js';
import { buildReleaseStatus } from './release-status.js';

test('technical catalogue is bounded and complete (11.07)', () => {
  assert.ok(TECHNICAL_EXERCISES.length >= 6);
  const ids = new Set(TECHNICAL_EXERCISES.map((item) => item.id));
  assert.equal(ids.size, TECHNICAL_EXERCISES.length);
  for (const exercise of TECHNICAL_EXERCISES) {
    assert.ok(exercise.topic.length > 0);
    assert.ok(exercise.prompt.length > 40);
    assert.ok(exercise.structure.length >= 4);
    assert.ok(exercise.rubric.length >= 4);
  }
  assert.equal(getTechnicalExercise('nope'), null);
});

test('technical coverage review reports covered/missing, never a score (11.07)', () => {
  const exercise = getTechnicalExercise('dsa-complexity')!;
  const review = reviewTechnicalAnswer(
    exercise,
    'A hash map gives O(1) lookup; for example finding a user id. However it uses more memory.',
  );
  assert.equal(review.kind, 'technical');
  assert.ok(review.covered.some((s) => s.id === 'concept'));
  assert.ok(review.covered.some((s) => s.id === 'tradeoffs'));
  assert.ok(review.missing.some((s) => s.id === 'verification'));
  assert.ok(!('score' in review));
  const empty = reviewTechnicalAnswer(exercise, '  ');
  assert.equal(empty.wordCount, 0);
  assert.equal(empty.covered.length, 0);
});

test('behavioral bank has STAR structure on every question (11.08)', () => {
  assert.ok(BEHAVIORAL_QUESTIONS.length >= 6);
  const ids = new Set(BEHAVIORAL_QUESTIONS.map((item) => item.id));
  assert.equal(ids.size, BEHAVIORAL_QUESTIONS.length);
  for (const question of BEHAVIORAL_QUESTIONS) {
    assert.ok(question.question.length > 30);
    assert.deepEqual(
      question.rubric.map((section) => section.id),
      ['situation', 'task', 'action', 'result'],
    );
    assert.equal(question.structure.length, 4);
  }
  assert.equal(getBehavioralQuestion('nope'), null);
});

test('behavioral coverage review detects STAR sections, never a score (11.08)', () => {
  const question = getBehavioralQuestion('deadline')!;
  const review = reviewBehavioralAnswer(
    question,
    'The situation was a release deadline. My task was the checkout fix. I built a smaller version and I checked it with tests. In the end we delivered on time and I learned to cut scope early.',
  );
  assert.equal(review.kind, 'behavioral');
  assert.deepEqual(
    review.covered.map((s) => s.id),
    ['situation', 'task', 'action', 'result'],
  );
  assert.equal(review.missing.length, 0);
  assert.ok(!('score' in review));
  const thin = reviewBehavioralAnswer(question, 'It went fine.');
  assert.ok(thin.missing.length >= 3);
  // Common first-person action verbs count as the Action section.
  const verbs = reviewBehavioralAnswer(
    question,
    'The situation was a flaky release. My role was clear. I implemented the fix, created tests, designed the rollout and coordinated the release. The result improved reliability.',
  );
  assert.ok(verbs.covered.some((s) => s.id === 'action'));
});

test('release status reports runtime facts and explicit unknowns (16.18)', () => {
  const status = buildReleaseStatus({
    version: '3.0.0',
    registrationEnabled: false,
    recruiterPortalEnabled: false,
    referralsEnabled: false,
    permittedLaunchSourceCount: 0,
    launchSourceCandidateCount: 9,
  });
  assert.equal(status.version, '3.0.0');
  assert.equal(status.registration.state, 'closed');
  assert.equal(status.features.recruiterPortalEnabled, false);
  assert.equal(status.features.referralsEnabled, false);
  assert.equal(status.providers.activation, 'none');
  assert.equal(status.providers.gate, 'B-06');
  assert.equal(status.legal.gate, 'B-03');
  assert.equal(status.legal.state, 'paused-by-owner');
  // Never fabricated: checklist counts are null and rollback host proof unknown.
  assert.equal(status.checklist.counts, null);
  assert.equal(status.rollback.provenOnHost, 'unknown');
  assert.ok(status.unknowns.length >= 3);
  const partial = buildReleaseStatus({
    version: '3.0.0',
    registrationEnabled: true,
    recruiterPortalEnabled: true,
    referralsEnabled: false,
    permittedLaunchSourceCount: 99,
    launchSourceCandidateCount: 9,
  });
  assert.equal(partial.registration.state, 'open');
  assert.equal(partial.providers.activation, 'partial');
  assert.equal(partial.providers.permittedLaunchSources, 9);
});

test('answer draft fact lists name only facts in the draft', () => {
  const notice = draftApplicationAnswer('notice-period', facts, { title: 'Engineer' });
  assert.deepEqual(notice.usedFacts, ['notice period', 'job title']);
  assert.deepEqual(notice.missingFacts, []);
  const salary = draftApplicationAnswer(
    'salary-expectation',
    { ...facts, techStack: [], yearsOfExperience: null },
    { title: 'Engineer', company: 'ExampleCo' },
  );
  assert.deepEqual(salary.usedFacts, ['job title', 'company name']);
  assert.deepEqual(salary.missingFacts, ['your salary expectation figure']);
  const experience = draftApplicationAnswer('relevant-experience', facts, {});
  assert.deepEqual(experience.usedFacts, ['years of experience', 'your key skills']);
  assert.deepEqual(experience.missingFacts, []);
});

test('unspecified availability never drafts an invented zero-day notice', () => {
  for (const availabilityStatus of ['not_specified', null, 'notice_period']) {
    const draft = draftApplicationAnswer(
      'notice-period',
      { ...facts, availabilityStatus, noticePeriodDays: 0 },
      { title: 'Engineer' },
    );
    assert.match(draft.draft, /\[confirm: notice period\]/);
    assert.ok(!draft.draft.includes('0 days'));
    assert.deepEqual(draft.missingFacts, ['notice period']);
  }
  const immediate = draftApplicationAnswer(
    'notice-period',
    { ...facts, availabilityStatus: 'immediate', noticePeriodDays: 0 },
    { title: 'Engineer' },
  );
  assert.match(immediate.draft, /available to join immediately/);
  const oneDay = draftApplicationAnswer(
    'notice-period',
    { ...facts, noticePeriodDays: 1 },
    { title: 'Engineer' },
  );
  assert.match(oneDay.draft, /notice period is 1 day\./);
});

test('answer draft cleans skills and singularises one year', () => {
  const draft = draftApplicationAnswer(
    'relevant-experience',
    {
      ...facts,
      techStack: [' React ', '', 'react', 'TypeScript', 'Node.js', 'Go', 'Rust', 'Python'],
      yearsOfExperience: 1,
    },
    {},
  );
  assert.match(draft.draft, /I have 1 year of experience/);
  assert.match(draft.draft, /working with React, TypeScript, Node\.js, Go, Rust\./);
  const invalid = draftApplicationAnswer(
    'strengths',
    { ...facts, yearsOfExperience: Number.NaN },
    {},
  );
  assert.match(invalid.draft, /\[confirm: years of experience\]/);
  assert.ok(!invalid.draft.includes('NaN'));
});

test('coverage terms match whole words and inflections, not substrings', () => {
  const gitCi = getTechnicalExercise('git-ci')!;
  // "decision"/"social"/"specific" contain "ci" but mention no CI at all.
  const substringOnly = reviewTechnicalAnswer(gitCi, 'My decision was social and specific.');
  assert.ok(!substringOnly.covered.some((section) => section.id === 'concept'));
  const real = reviewTechnicalAnswer(
    gitCi,
    'The CI pipeline runs on every branch; for example a pull request check. However deployment can fail, so we verify with tests and logging.',
  );
  assert.deepEqual(
    real.covered.map((section) => section.id),
    ['concept', 'example', 'tradeoffs', 'verification'],
  );
  const react = getTechnicalExercise('react-rendering')!;
  // "monkey" is not a key; "keys" is.
  assert.ok(
    !reviewTechnicalAnswer(react, 'A monkey ate the banana.').covered.some(
      (section) => section.id === 'concept',
    ),
  );
  assert.ok(
    reviewTechnicalAnswer(react, 'Stable keys stop list rows re-rendering.').covered.some(
      (section) => section.id === 'concept',
    ),
  );
});

test('answer draft collapses typed title/company to one line', () => {
  const draft = draftApplicationAnswer('why-this-role', facts, {
    title: 'Frontend\nEngineer',
    company: 'Example\tCo',
  });
  assert.match(draft.draft, /Frontend Engineer role at Example Co/);
  assert.ok(!draft.draft.includes('\n'));
});

test('system-design coverage also matches whole words only', () => {
  const exercise = getSystemDesignExercise('url-shortener')!;
  const review = reviewSystemDesignAnswer(
    exercise,
    'The capital is suitable for a scalable redirect service with retries.',
  );
  assert.ok(!review.covered.some((section) => section.id === 'api'));
  assert.ok(!review.covered.some((section) => section.id === 'data'));
  assert.ok(review.covered.some((section) => section.id === 'reliability'));
});
