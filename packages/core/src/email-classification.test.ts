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

test('negated wording never classifies as the positive category it names', () => {
  // Terminal negations classify as rejection and raise no interview event.
  for (const text of [
    'Thank you for applying. You have not been shortlisted for this role.',
    'We are not inviting you for an interview.',
  ]) {
    const result = classifyApplicationEmail(text);
    assert.equal(result.category, 'rejection', text);
    assert.equal(result.suggestedLeadStatus, 'rejected', text);
    assert.equal(result.scores.interview_invitation, 0, text);
    assert.ok(
      result.detectedEvents.every((event) => event.type === 'rejection'),
      text,
    );
  }

  // Suppressed negations classify as other, suggest nothing and raise
  // no event for the category they name.
  for (const text of [
    'There is no offer for this role at the moment.',
    'We are not pleased to offer you the role.',
    'Please do not accept the offer until we confirm the details.',
    'No online assessment is required for this application.',
    'You are not required to complete the assessment.',
    'No interview is scheduled for you at this time.',
    'Your application is not under review any longer.',
  ]) {
    const result = classifyApplicationEmail(text);
    assert.equal(result.category, 'other', text);
    assert.equal(result.suggestedLeadStatus, null, text);
    assert.deepEqual(result.detectedEvents, [], text);
  }

  // The unnegated forms still classify positively.
  assert.equal(
    classifyApplicationEmail('Please complete the online assessment this week.').category,
    'assessment',
  );
  assert.equal(classifyApplicationEmail('We are pleased to offer you the role.').category, 'offer');
});

test('negated action and deadline phrases are not reported as required', () => {
  const received = classifyApplicationEmail(
    'Thank you for applying. Your application has been received. No action required from you.',
  );
  assert.equal(received.category, 'application_received');
  assert.equal(received.actionRequired, false);

  const negatedOnly = classifyApplicationEmail(
    'Your online assessment link is ready for 2027-02-01. There is no deadline for it.',
  );
  assert.equal(negatedOnly.deadlineMentioned, false);
  assert.ok(negatedOnly.detectedEvents.every((event) => event.type !== 'deadline'));

  // A real action alongside the negated phrase still counts.
  const mixed = classifyApplicationEmail(
    'No action required today. Please confirm your availability for the interview invitation.',
  );
  assert.equal(mixed.actionRequired, true);
});

test('every category and detected event carries the signals that scored it', () => {
  // Runner-up events scored by the 12.16 table still explain themselves:
  // the base classifier's winning signals are not the only ones that count.
  const mixed = classifyApplicationEmail(
    'You are invited to interview. This is the next round. ' +
      'We regret to inform you that you have not been selected.',
  );
  assert.equal(mixed.category, 'rejection');
  assert.deepEqual(mixed.detectedEvents.find((event) => event.type === 'interview')?.signals, [
    'interview:invited-to-interview',
    'interview:next-round',
  ]);
  assert.deepEqual(mixed.detectedEvents.find((event) => event.type === 'rejection')?.signals, [
    'rejection:regret-to-inform',
    'rejection:not-selected',
  ]);

  const offerRunnerUp = classifyApplicationEmail(
    'Interview invitation. Next round is the technical round. ' +
      'We are pleased to offer you the role.',
  );
  assert.deepEqual(offerRunnerUp.detectedEvents.find((event) => event.type === 'offer')?.signals, [
    'offer:pleased-to-offer',
  ]);

  // A supplementary phrase that breaks a base-classifier tie does not
  // replace the base signals that also scored the winning category.
  const tieBroken = classifyApplicationEmail(
    'Thank you for applying. You are invited to interview. Your interview is scheduled.',
  );
  assert.equal(tieBroken.category, 'interview_invitation');
  assert.deepEqual(tieBroken.signals, ['interview:invited-to-interview', 'interview:is-scheduled']);
  assert.deepEqual(tieBroken.detectedEvents[0]?.signals, tieBroken.signals);

  // Supplementary phrases can also lift a category above the base winner;
  // its base signals and the runner-up event's signals both survive.
  const lifted = classifyApplicationEmail(
    'We regret to inform you. Next round details: your interview is scheduled. ' +
      'Please confirm your availability.',
  );
  assert.equal(lifted.category, 'interview_invitation');
  assert.deepEqual(lifted.signals, [
    'interview:next-round',
    'interview:is-scheduled',
    'interview:confirm-availability',
  ]);
  assert.deepEqual(lifted.detectedEvents.find((event) => event.type === 'rejection')?.signals, [
    'rejection:regret-to-inform',
  ]);

  const received = classifyApplicationEmail(
    'Your application has been received. Your application is under review. ' +
      'We regret to inform you.',
  );
  assert.equal(received.category, 'application_received');
  assert.deepEqual(received.signals, [
    'applied:application-received',
    'applied:application-under-review',
  ]);
  assert.deepEqual(received.detectedEvents.find((event) => event.type === 'rejection')?.signals, [
    'rejection:regret-to-inform',
  ]);

  // The same phrase scored by both tables is reported once, not twice.
  const notShortlisted = classifyApplicationEmail('You have not been shortlisted for this role.');
  assert.equal(notShortlisted.category, 'rejection');
  assert.deepEqual(notShortlisted.signals, ['rejection:not-shortlisted']);
  assert.deepEqual(notShortlisted.detectedEvents[0]?.signals, ['rejection:not-shortlisted']);

  for (const result of [mixed, offerRunnerUp, tieBroken, lifted, received, notShortlisted])
    for (const event of result.detectedEvents)
      assert.ok(event.signals.length > 0, `${event.type} event must carry its signals`);
});

test('month-name dates need a real month name, and link hosts are the parsed host', () => {
  const invented = classifyApplicationEmail(
    'Your interview is scheduled. The 5 marathon 2027 and 5 mayonnaise 2027 are not dates.',
  );
  assert.deepEqual(invented.dates, []);
  const real = classifyApplicationEmail(
    'Your interview is scheduled on 5 September 2027, also written Sept 6, 2027.',
  );
  assert.deepEqual(real.dates, ['2027-09-05', '2027-09-06']);

  // Userinfo is not the host: the dotted label before `@` must not be
  // reported as the site the link actually goes to, and credentials or
  // ports never appear in the result.
  const spoofed = classifyApplicationEmail(
    'Interview invitation. Join https://meet.example.com@evil.example.net/room ' +
      'or https://user:secret@real.example.com:8443/join?token=abc.',
  );
  assert.deepEqual(spoofed.linkHosts, ['evil.example.net', 'real.example.com']);
});
