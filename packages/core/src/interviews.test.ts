/**
 * Unit tests for structured interview feedback validation (11.12).
 * Feedback is candidate-recorded only; omitted fields keep older clients
 * working (defaults on create, preservation on update is covered by the
 * interviews integration test).
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { createInterviewRoundSchema, updateInterviewRoundSchema } from './interviews.js';

const base = {
  title: 'Technical round',
  startsAt: '2030-05-10T15:00:00.000Z',
  timeZone: 'Asia/Kolkata',
  format: 'video',
  status: 'scheduled',
  contacts: [],
  checklist: [],
  notes: '',
  reminderAt: null,
  resumeUploadIds: [],
};

test('feedback fields are optional so existing clients keep working', () => {
  const parsed = createInterviewRoundSchema.parse(base);
  assert.equal(parsed.feedbackOutcome, undefined);
  assert.equal(updateInterviewRoundSchema.parse({ ...base, revision: 1 }).revision, 1);
});

test('structured feedback accepts every outcome and bounded text', () => {
  for (const feedbackOutcome of ['pending', 'advanced', 'rejected', 'offer', 'no_decision']) {
    const parsed = createInterviewRoundSchema.parse({
      ...base,
      status: 'completed',
      feedbackOutcome,
      feedbackOutcomeReason: '  Recorded by the candidate  ',
      feedbackStrengths: 'Clear examples',
      feedbackImprovements: 'Shorter answers',
      feedbackFollowUpAction: 'Send thank-you note',
      feedbackFollowUpAt: '2030-05-12T04:30:00.000Z',
    });
    assert.equal(parsed.feedbackOutcome, feedbackOutcome);
    assert.equal(parsed.feedbackOutcomeReason, 'Recorded by the candidate');
  }
});

test('feedback rejects unknown outcomes, overlong text and unpaired follow-up dates', () => {
  assert.equal(
    createInterviewRoundSchema.safeParse({ ...base, feedbackOutcome: 'hired' }).success,
    false,
  );
  assert.equal(
    createInterviewRoundSchema.safeParse({ ...base, feedbackOutcomeReason: 'x'.repeat(1001) })
      .success,
    false,
  );
  assert.equal(
    createInterviewRoundSchema.safeParse({ ...base, feedbackStrengths: 'x'.repeat(2001) }).success,
    false,
  );
  assert.equal(
    createInterviewRoundSchema.safeParse({ ...base, feedbackFollowUpAction: 'x'.repeat(501) })
      .success,
    false,
  );
  const unpaired = createInterviewRoundSchema.safeParse({
    ...base,
    feedbackFollowUpAt: '2030-05-12T04:30:00.000Z',
  });
  assert.equal(unpaired.success, false);
  if (!unpaired.success)
    assert.equal(unpaired.error.issues[0]?.path.join('.'), 'feedbackFollowUpAction');
  // Clearing the date while keeping the action is fine.
  assert.equal(
    createInterviewRoundSchema.safeParse({
      ...base,
      feedbackFollowUpAction: 'Send thank-you note',
      feedbackFollowUpAt: null,
    }).success,
    true,
  );
});
