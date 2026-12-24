import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jobInterviewQuestions } from './job-interview-questions.js';

const posting = {
  leadId: 'lead-1',
  title: 'Senior Frontend Engineer',
  company: 'Example Labs',
  skillsAvailable: true,
  matchedSkills: ['React', 'TypeScript', 'react', '  '],
  missingSkills: ['GraphQL', 'Kubernetes'],
  missingRequiredSkills: ['GraphQL'],
  missingPreferredSkills: ['Kubernetes', 'GraphQL'],
};

test('job questions are generated from the saved posting only (11.06)', () => {
  const result = jobInterviewQuestions(posting);
  assert.equal(result.method, 'rules-v1');
  assert.equal(result.generatedFrom, 'saved-posting');
  assert.equal(
    result.sourceLabel,
    'Generated from your saved posting: Senior Frontend Engineer at Example Labs',
  );
  // Title/company questions plus de-duplicated matched and missing skills.
  const kinds = result.questions.map((question) => question.kind);
  assert.ok(kinds.includes('role'));
  assert.ok(kinds.includes('company'));
  assert.equal(kinds.filter((kind) => kind === 'matched-skill').length, 2);
  assert.equal(kinds.filter((kind) => kind === 'missing-skill').length, 2);
  const matched = result.questions.find((question) => question.id === 'matched-skill-1');
  assert.match(matched!.question, /React/);
  assert.deepEqual(matched!.basis, [{ field: 'matchedSkills', value: 'React' }]);
  const missingRequired = result.questions.find(
    (question) => question.id === 'missing-required-skill-1',
  );
  assert.match(missingRequired!.question, /requires GraphQL/);
  assert.deepEqual(missingRequired!.basis, [{ field: 'missingRequiredSkills', value: 'GraphQL' }]);
  // Required gaps come before preferred gaps, mirroring match evidence.
  const ids = result.questions.map((question) => question.id);
  assert.ok(ids.indexOf('missing-required-skill-1') < ids.indexOf('missing-preferred-skill-1'));
  // Honest labelling: practice only, no employer facts beyond the posting.
  assert.ok(result.limitations.some((limit) => limit.includes('not the employer')));
  assert.ok(result.limitations.some((limit) => limit.includes('no employer facts')));
  // Deterministic: same saved posting, same questions.
  assert.deepEqual(jobInterviewQuestions(posting), result);
});

test('without a match breakdown no skill questions are invented (11.06)', () => {
  const result = jobInterviewQuestions({
    ...posting,
    skillsAvailable: false,
    matchedSkills: [],
    missingSkills: [],
    missingRequiredSkills: [],
    missingPreferredSkills: [],
  });
  assert.equal(result.skillsAvailable, false);
  assert.ok(result.questions.every((question) => !question.kind.includes('skill')));
  assert.ok(result.limitations.some((limit) => limit.includes('no match breakdown')));
  assert.ok(result.questions.length >= 3);
});

test('flat missing list is used only when no required/preferred split exists (11.06)', () => {
  const result = jobInterviewQuestions({
    ...posting,
    missingRequiredSkills: [],
    missingPreferredSkills: [],
  });
  const missing = result.questions.filter((question) => question.kind === 'missing-skill');
  assert.equal(missing.length, 2);
  assert.deepEqual(missing[0]!.basis, [{ field: 'missingSkills', value: 'GraphQL' }]);
});

test('saved posting text is single-line and never splits a character at the bound', () => {
  const result = jobInterviewQuestions({
    ...posting,
    title: `${'a'.repeat(159)}🙂Engineer`,
    company: 'Example\nLabs',
    matchedSkills: [`${'b'.repeat(79)}🙂`],
  });
  // The emoji would straddle the 160-unit bound, so it is dropped whole
  // instead of leaving a lone surrogate in the question.
  assert.equal(result.title, 'a'.repeat(159));
  assert.equal(result.company, 'Example Labs');
  assert.ok(!result.questions.some((question) => question.question.includes('\n')));
  const matched = result.questions.find((question) => question.id === 'matched-skill-1');
  assert.equal(matched?.basis[0]?.value, 'b'.repeat(79));
});
