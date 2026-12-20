import assert from 'node:assert/strict';
import test from 'node:test';
import { compareStoredOffers, offerCreateSchema, offerWithBreakdown } from './offers.js';
import { buildInterviewCalendar, type InterviewRound } from './interviews.js';
import { negotiationGuidance } from './negotiation.js';

const stored = (label: string, currency: string, baseSalary: number) => ({
  id: '00000000-0000-4000-8000-000000000001',
  label,
  currency,
  components: { baseSalary, variablePay: 100_000 },
  createdAt: new Date('2026-12-19T00:00:00Z'),
  updatedAt: new Date('2026-12-19T00:00:00Z'),
});

test('offer input is bounded and total CTC must be above zero', () => {
  assert.equal(
    offerCreateSchema.safeParse({ label: 'A', components: { baseSalary: 0 } }).success,
    false,
  );
  assert.equal(
    offerCreateSchema.safeParse({ label: 'A', components: { baseSalary: -1 } }).success,
    false,
  );
  assert.equal(
    offerCreateSchema.safeParse({ label: 'A', currency: 'inr', components: { baseSalary: 1 } })
      .success,
    false,
  );
  const parsed = offerCreateSchema.parse({ label: ' A ', components: { baseSalary: 900_000 } });
  assert.equal(parsed.currency, 'INR');
  assert.equal(parsed.label, 'A');
});

test('breakdown is computed on read and comparison refuses cross-currency', () => {
  const a = offerWithBreakdown(stored('A', 'INR', 900_000));
  assert.equal(a.breakdown.totalCtc, 1_000_000);
  assert.match(a.breakdown.assumptions.join(' '), /BEFORE income tax/);
  const comparison = compareStoredOffers(
    stored('A', 'INR', 900_000),
    stored('B', 'INR', 1_100_000),
  );
  assert.equal(comparison.higherCtc, 'b');
  assert.equal(comparison.ctcDelta, 200_000);
  assert.throws(
    () => compareStoredOffers(stored('A', 'INR', 1), stored('B', 'USD', 1)),
    /different currencies/,
  );
});

test('interview calendar export is deterministic and excludes contacts and notes', () => {
  const round: InterviewRound = {
    id: '00000000-0000-4000-8000-000000000002',
    leadId: '00000000-0000-4000-8000-000000000003',
    title: 'Technical round, panel',
    startsAt: new Date('2026-12-20T10:00:00Z'),
    timeZone: 'Asia/Kolkata',
    format: 'video',
    status: 'cancelled',
    contacts: [{ name: 'Private Person', role: null, email: 'private@example.com' }],
    checklist: [],
    notes: 'private note',
    reminderAt: null,
    feedbackOutcome: 'rejected',
    feedbackOutcomeReason: 'private outcome reason',
    feedbackStrengths: 'private strength',
    feedbackImprovements: 'private improvement',
    feedbackFollowUpAction: 'private follow-up',
    feedbackFollowUpAt: null,
    resumeUploadIds: [],
    revision: 3,
    createdAt: new Date('2026-12-19T00:00:00Z'),
    updatedAt: new Date('2026-12-19T00:00:00Z'),
  };
  const ics = buildInterviewCalendar([round], new Date('2026-12-19T00:00:00Z'));
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /SUMMARY:Technical round\\, panel/);
  assert.match(ics, /STATUS:CANCELLED/);
  assert.match(ics, /SEQUENCE:3/);
  assert.doesNotMatch(
    ics,
    /private@example\.com|private note|Private Person|private outcome|private strength|private improvement|private follow-up/,
  );
});

test('negotiation guidance is deterministic arithmetic on entered numbers only', () => {
  const offer = offerWithBreakdown({
    id: '00000000-0000-4000-8000-000000000009',
    label: 'Offer',
    currency: 'INR',
    components: { baseSalary: 800_000, variablePay: 400_000, joiningBonus: 100_000 },
    createdAt: new Date('2026-12-19T00:00:00Z'),
    updatedAt: new Date('2026-12-19T00:00:00Z'),
  });
  const guidance = negotiationGuidance(offer.components, offer.breakdown, {
    currentTotalCtc: 1_000_000,
    targetTotalCtc: 1_500_000,
    competingTotalCtc: 1_400_000,
  });
  assert.equal(guidance.totalCtc, offer.breakdown.totalCtc);
  assert.ok(guidance.variableSharePercent >= 20);
  assert.equal(guidance.gapToTarget, 1_500_000 - offer.breakdown.totalCtc);
  assert.equal(guidance.gapToCompeting, 1_400_000 - offer.breakdown.totalCtc);
  assert.ok(guidance.hikePercent !== null && guidance.hikePercent > 0);
  assert.ok(guidance.observations.some((line) => line.includes('variable pay')));
  assert.ok(guidance.cautions.some((line) => line.includes('not market data')));
  const bare = negotiationGuidance(offer.components, offer.breakdown);
  assert.equal(bare.hikePercent, null);
  assert.equal(bare.gapToTarget, null);
  assert.equal(bare.gapToCompeting, null);
});
