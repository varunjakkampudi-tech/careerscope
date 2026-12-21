import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyApplicationEmail, classifyEmailSchema } from './email-classification.js';

/**
 * Application email classification (12.14) and interview/rejection/offer
 * detection (12.15) over text the candidate pastes. No mailbox is read,
 * nothing is stored, and a suggested status always needs the candidate's
 * own confirmation on the lead.
 */

test('classifies each application email category from clear wording', () => {
  const cases: Array<[string, string]> = [
    [
      'Thank you for applying. Your application has been received and is under review.',
      'application_received',
    ],
    [
      'Please complete the online assessment. The coding challenge link expires on 2027-01-15.',
      'assessment',
    ],
    [
      'We would like to invite you for an interview. Please confirm your availability.',
      'interview_invitation',
    ],
    ['We are pleased to offer you the role. Your offer letter is attached.', 'offer'],
    [
      'We regret to inform you that we will not be moving forward with your application.',
      'rejection',
    ],
    [
      'I came across your profile and your profile matches an opening. Would you be interested?',
      'recruiter_outreach',
    ],
    ['Your job alert: new jobs matching your saved search are here.', 'job_alert'],
  ];
  for (const [text, category] of cases) {
    const result = classifyApplicationEmail(text);
    assert.equal(result.category, category, text);
    assert.equal(result.textStored, false);
    assert.ok(result.signals.length > 0, text);
  }
});

test('unclear or tied wording classifies as other and suggests nothing', () => {
  const unclear = classifyApplicationEmail('Hello, this is a general update about our company.');
  assert.equal(unclear.category, 'other');
  assert.equal(unclear.confidence, 'low');
  assert.equal(unclear.suggestedLeadStatus, null);
  assert.equal(unclear.needsReview, true);
  assert.deepEqual(unclear.detectedEvents, []);

  const tied = classifyApplicationEmail(
    'Thank you for applying. We regret to inform you of the outcome.',
  );
  assert.equal(tied.category, 'other');
  assert.equal(tied.suggestedLeadStatus, null);
  assert.equal(tied.needsReview, true);
});

test('detects interview, offer and rejection events with confidence, never silently', () => {
  const interview = classifyApplicationEmail(
    'Interview invitation: your interview is scheduled on 12 January 2027 at 10:30 AM. ' +
      'Join at https://meet.example.com/room/secret-token. Please confirm your availability.',
  );
  assert.equal(interview.category, 'interview_invitation');
  assert.equal(interview.suggestedLeadStatus, 'interviewing');
  assert.equal(interview.requiresCandidateConfirmation, true);
  assert.deepEqual(
    interview.detectedEvents.map((event) => event.type),
    ['interview'],
  );
  assert.equal(interview.detectedEvents[0]!.confidence, 'high');
  assert.deepEqual(interview.dates, ['2027-01-12']);
  assert.deepEqual(interview.times, ['10:30 AM']);
  // Host only: the meeting path/token from the pasted text is not returned.
  assert.deepEqual(interview.linkHosts, ['meet.example.com']);
  assert.equal(interview.actionRequired, true);

  const offer = classifyApplicationEmail(
    'We are pleased to offer you the position. Please accept the offer by 20/01/2027.',
  );
  assert.equal(offer.suggestedLeadStatus, 'offer');
  assert.deepEqual(
    offer.detectedEvents.map((event) => event.type),
    ['offer', 'deadline'],
  );
  assert.deepEqual(offer.dates, ['2027-01-20']);
  assert.equal(offer.deadlineMentioned, true);

  const rejection = classifyApplicationEmail(
    'After the technical round, we have decided to move forward with other candidates. ' +
      'You have not been selected for this role.',
  );
  assert.equal(rejection.category, 'rejection');
  assert.equal(rejection.suggestedLeadStatus, 'rejected');
  assert.ok(rejection.detectedEvents.some((event) => event.type === 'rejection'));
});

test('a single weak phrase raises no event and dates are never guessed', () => {
  const weak = classifyApplicationEmail('We will keep your resume on file for future openings.');
  assert.deepEqual(weak.detectedEvents, []);

  const dates = classifyApplicationEmail(
    'Your interview is scheduled. Dates mentioned: 31/02/2027, 2027-13-01 and January 5, 2027.',
  );
  // Impossible calendar dates are dropped, not reinterpreted.
  assert.deepEqual(dates.dates, ['2027-01-05']);
});

test('assessment and alert emails suggest no lead status', () => {
  const assessment = classifyApplicationEmail(
    'Please complete the assessment before the deadline on 2027-02-01.',
  );
  assert.equal(assessment.category, 'assessment');
  assert.equal(assessment.suggestedLeadStatus, null);
  assert.equal(assessment.requiresCandidateConfirmation, false);
  assert.deepEqual(
    assessment.detectedEvents.map((event) => event.type),
    ['assessment', 'deadline'],
  );
});

test('pasted text is bounded and extra fields are refused', () => {
  assert.equal(classifyEmailSchema.safeParse({ text: 'short' }).success, false);
  assert.equal(classifyEmailSchema.safeParse({ text: 'x'.repeat(8001) }).success, false);
  assert.equal(
    classifyEmailSchema.safeParse({ text: 'Thank you for applying to us.', extra: 1 }).success,
    false,
  );
  assert.equal(
    classifyEmailSchema.safeParse({ text: 'Thank you for applying to us.' }).success,
    true,
  );
});
