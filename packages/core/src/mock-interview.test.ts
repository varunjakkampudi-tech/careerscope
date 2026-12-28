import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMockInterviewSession, reviewMockInterview } from './mock-interview.js';

const posting = {
  leadId: 'lead-1',
  title: 'Senior Frontend Engineer',
  company: 'Example Labs',
  skillsAvailable: true,
  matchedSkills: ['React'],
  missingSkills: ['GraphQL'],
  missingRequiredSkills: ['GraphQL'],
  missingPreferredSkills: [],
};

test('mock session from a saved posting is ordered and bounded (11.10)', () => {
  const session = buildMockInterviewSession(posting);
  assert.equal(session.method, 'rules-v1');
  assert.equal(session.source, 'saved-posting');
  assert.equal(session.leadId, 'lead-1');
  assert.ok(session.questions.length >= 4 && session.questions.length <= 6);
  assert.equal(session.questions[0]?.id, 'role-fit');
  assert.ok(session.questions.every((item) => item.guidance.length > 0));
  assert.equal(
    session.totalSuggestedMinutes,
    session.questions.reduce((sum, item) => sum + item.suggestedMinutes, 0),
  );
  // Deterministic and honestly limited; no employer prediction claimed.
  assert.deepEqual(buildMockInterviewSession(posting), session);
  assert.ok(session.limitations.some((limit) => limit.includes('not stored')));
  assert.ok(session.limitations.some((limit) => limit.includes('does not predict')));
});

test('generic mock session needs no saved posting (11.10)', () => {
  const session = buildMockInterviewSession(null);
  assert.equal(session.source, 'generic-catalogue');
  assert.equal(session.leadId, null);
  assert.equal(session.questions.length, 6);
  assert.equal(session.questions[0]?.id, 'generic-introduction');
});

test('mock review reports practice coverage only (11.10)', () => {
  const session = buildMockInterviewSession(null);
  const review = reviewMockInterview(session, [
    {
      questionId: 'generic-introduction',
      answer:
        'The situation was a slow dashboard and my task was to fix it. First I measured, then I rebuilt the list. For example, in that project I built a virtualised table. The result improved load time by 40% and I learned to measure first.',
    },
    { questionId: 'generic-closing', answer: 'I would ask about the team.' },
  ]);
  assert.equal(review.answeredQuestions, 2);
  assert.equal(review.totalQuestions, 6);
  const intro = review.perQuestion.find((item) => item.questionId === 'generic-introduction');
  assert.deepEqual(
    intro?.covered.map((item) => item.id),
    ['structure', 'example', 'result'],
  );
  const unanswered = review.perQuestion.find(
    (item) => item.questionId !== 'generic-introduction' && item.wordCount === 0,
  );
  assert.equal(unanswered?.missing.length, 3);
  assert.equal(review.practiceCoverage.total, 18);
  assert.ok(review.practiceCoverage.covered >= 3);
  assert.equal(
    review.practiceCoverage.percent,
    Math.round((review.practiceCoverage.covered / 18) * 100),
  );
  assert.ok(review.limitations.some((limit) => limit.includes('does not predict')));
});

test('mock review refuses invented or duplicate questions (11.10)', () => {
  const session = buildMockInterviewSession(posting);
  assert.throws(
    () => reviewMockInterview(session, [{ questionId: 'made-up', answer: 'x' }]),
    /Unknown question/,
  );
  assert.throws(
    () =>
      reviewMockInterview(session, [
        { questionId: 'role-fit', answer: 'a' },
        { questionId: 'role-fit', answer: 'b' },
      ]),
    /Duplicate answer/,
  );
});

test('mock review does not count substrings of unrelated words as coverage', () => {
  const session = buildMockInterviewSession(null);
  const review = reviewMockInterview(session, [
    {
      questionId: 'generic-introduction',
      // Contains "task" (multitasking), "project" is absent, "result" is
      // absent: no section is actually mentioned.
      answer: 'Multitasking is something I enjoy and I am results-oriented in general.',
    },
  ]);
  const intro = review.perQuestion.find((item) => item.questionId === 'generic-introduction');
  // "results" is a real mention of the result section; structure/example are not.
  assert.deepEqual(
    intro?.covered.map((item) => item.id),
    ['result'],
  );
});

test('mock review does not count negated mentions as coverage (11.10)', () => {
  const session = buildMockInterviewSession(null);
  const negated = reviewMockInterview(session, [
    {
      questionId: 'generic-introduction',
      answer: 'I have no example and no result to share, and I did not improve anything.',
    },
  ]);
  const intro = negated.perQuestion.find((item) => item.questionId === 'generic-introduction');
  assert.deepEqual(
    intro?.missing.map((item) => item.id),
    ['structure', 'example', 'result'],
  );
  // Affirming and later unnegated mentions still count.
  const honest = reviewMockInterview(session, [
    {
      questionId: 'generic-introduction',
      answer:
        'I could not give an example from that role. For example, in my last project I built the dashboard, and not only did the result improve, it halved load time.',
    },
  ]);
  const honestIntro = honest.perQuestion.find((item) => item.questionId === 'generic-introduction');
  assert.ok(honestIntro?.covered.some((item) => item.id === 'example'));
  assert.ok(honestIntro?.covered.some((item) => item.id === 'result'));
  // A concrete first-person action verb is example evidence on its own.
  const acted = reviewMockInterview(session, [
    {
      questionId: 'generic-introduction',
      answer: 'I implemented the checkout fix and coordinated the release.',
    },
  ]);
  assert.ok(
    acted.perQuestion
      .find((item) => item.questionId === 'generic-introduction')
      ?.covered.some((item) => item.id === 'example'),
  );
});

test('mock session ids are unique and whitespace answers count as unanswered (11.10)', () => {
  const busy = buildMockInterviewSession({
    ...posting,
    matchedSkills: ['React', 'TypeScript', 'CSS', 'Testing'],
    missingSkills: ['GraphQL', 'Docker', 'AWS'],
    missingRequiredSkills: ['GraphQL', 'Docker', 'AWS'],
  });
  assert.ok(busy.questions.length <= 6);
  assert.equal(new Set(busy.questions.map((item) => item.id)).size, busy.questions.length);
  // Four matched skills must not truncate every gap question away: the
  // session reserves slots for honest gap practice (11.10).
  assert.ok(
    busy.questions.some((item) => item.kind === 'missing-skill'),
    'busy session keeps at least one missing-skill gap question',
  );
  assert.ok(busy.questions.some((item) => item.kind === 'matched-skill'));
  const generic = buildMockInterviewSession(null);
  assert.equal(new Set(generic.questions.map((item) => item.id)).size, generic.questions.length);
  const review = reviewMockInterview(generic, [
    { questionId: 'generic-introduction', answer: '   ' },
  ]);
  assert.equal(review.answeredQuestions, 0);
  assert.equal(review.practiceCoverage.covered, 0);
  assert.equal(review.practiceCoverage.percent, 0);
});
