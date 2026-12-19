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
