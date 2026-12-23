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

test('calendar listing selects upcoming rounds first and discloses truncation', async () => {
  const { InterviewRepository } = await import('./interviews.js');
  const statements: Array<{ text: string; values?: unknown[] }> = [];
  const row = (id: string, startsAt: string) => ({
    id,
    leadId: '11111111-1111-4111-8111-111111111111',
    title: 'Round',
    startsAt: new Date(startsAt),
    timeZone: 'Asia/Kolkata',
    format: 'video',
    status: 'scheduled',
    contacts: [],
    checklist: [],
    notes: '',
    reminderAt: null,
    feedbackOutcome: 'pending',
    feedbackOutcomeReason: '',
    feedbackStrengths: '',
    feedbackImprovements: '',
    feedbackFollowUpAction: '',
    feedbackFollowUpAt: null,
    revision: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    resumeUploadIds: [],
  });
  const database = {
    pool: {
      query: async (text: string, values?: unknown[]) => {
        statements.push({ text, values });
        return {
          rows: [
            row('22222222-2222-4222-8222-222222222222', '2030-01-02T00:00:00.000Z'),
            row('33333333-3333-4333-8333-333333333333', '2020-01-01T00:00:00.000Z'),
            row('44444444-4444-4444-8444-444444444444', '2019-01-01T00:00:00.000Z'),
          ],
          rowCount: 3,
        };
      },
    },
  } as never;
  const result = await new InterviewRepository(database).listAll(
    '11111111-1111-4111-8111-111111111111',
    2,
  );
  assert.equal(result.truncated, true);
  assert.deepEqual(
    result.rounds.map((round) => round.id),
    ['33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222'],
    'returned rounds are in start-time order for the calendar file',
  );
  assert.ok(statements[0]!.text.includes('starts_at >= now()'));
  assert.equal(statements[0]!.values?.[1], 3, 'one extra row is fetched to detect truncation');
});

test('feedback follow-up cannot predate the interview', () => {
  const early = createInterviewRoundSchema.safeParse({
    ...base,
    status: 'completed',
    feedbackFollowUpAction: 'Send thank-you note',
    feedbackFollowUpAt: '2030-05-10T14:59:59.000Z',
  });
  assert.equal(early.success, false);
  if (!early.success) assert.equal(early.error.issues[0]?.path.join('.'), 'feedbackFollowUpAt');
  // At or after the start is fine.
  for (const feedbackFollowUpAt of ['2030-05-10T15:00:00.000Z', '2030-05-12T04:30:00.000Z'])
    assert.equal(
      createInterviewRoundSchema.safeParse({
        ...base,
        status: 'completed',
        feedbackFollowUpAction: 'Send thank-you note',
        feedbackFollowUpAt,
      }).success,
      true,
    );
});

test('interview write input refuses control characters and absurd years', () => {
  // A raw control byte in the title would malform the whole calendar export.
  assert.equal(
    createInterviewRoundSchema.safeParse({ ...base, title: 'Round\u0001one' }).success,
    false,
  );
  assert.equal(
    createInterviewRoundSchema.safeParse({ ...base, title: 'Round\none' }).success,
    false,
  );
  assert.equal(
    createInterviewRoundSchema.safeParse({
      ...base,
      contacts: [{ name: 'A\u0007B', role: null, email: null }],
    }).success,
    false,
  );
  assert.equal(
    createInterviewRoundSchema.safeParse({
      ...base,
      checklist: [
        { id: '11111111-1111-4111-8111-111111111111', label: 'Prep\u001f', completed: false },
      ],
    }).success,
    false,
  );
  assert.equal(
    createInterviewRoundSchema.safeParse({ ...base, notes: 'line one\nline\ttwo' }).success,
    true,
    'notes keep ordinary newlines and tabs',
  );
  assert.equal(
    createInterviewRoundSchema.safeParse({ ...base, notes: 'bad\u0000note' }).success,
    false,
  );
  for (const startsAt of ['0999-05-10T15:00:00.000Z', '9999-05-10T15:00:00.000Z'])
    assert.equal(createInterviewRoundSchema.safeParse({ ...base, startsAt }).success, false);
  assert.equal(
    createInterviewRoundSchema.safeParse({ ...base, reminderAt: '9999-05-09T15:00:00.000Z' })
      .success,
    false,
  );
});
