import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareStoredOffers,
  offerCreateSchema,
  offerFxQuerySchema,
  offerDeadlineState,
  offerPatchSchema,
  offerWithBreakdown,
} from './offers.js';
import { buildInterviewCalendar, type InterviewRound } from './interviews.js';
import { negotiationGuidance } from './negotiation.js';

const stored = (label: string, currency: string, baseSalary: number) => ({
  id: '00000000-0000-4000-8000-000000000001',
  label,
  currency,
  components: { baseSalary, variablePay: 100_000 },
  leadId: null,
  decisionStatus: 'pending' as const,
  decisionDeadline: null,
  negotiationNote: '',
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
  // Control characters cannot be stored in Postgres text; refusing them at
  // validation is a 400 instead of a database 500. The note stays multi-line.
  assert.equal(
    offerCreateSchema.safeParse({ label: 'A\u0000B', components: { baseSalary: 1 } }).success,
    false,
  );
  assert.equal(
    offerCreateSchema.safeParse({
      label: 'A',
      negotiationNote: 'a\u0000b',
      components: { baseSalary: 1 },
    }).success,
    false,
  );
  assert.equal(
    offerCreateSchema.safeParse({
      label: 'A',
      negotiationNote: 'line one\nline two',
      components: { baseSalary: 1 },
    }).success,
    true,
  );
  assert.equal(offerPatchSchema.safeParse({ label: 'A\nB' }).success, false);
});

test('breakdown is computed on read and comparison refuses cross-currency', () => {
  const a = offerWithBreakdown(stored('A', 'INR', 900_000));
  assert.equal(a.breakdown.totalCtc, 1_000_000);
  assert.match(a.breakdown.assumptions.join(' '), /BEFORE income tax/);
  const { comparison, conversion } = compareStoredOffers(
    stored('A', 'INR', 900_000),
    stored('B', 'INR', 1_100_000),
  );
  assert.equal(comparison.higherCtc, 'b');
  assert.equal(comparison.ctcDelta, 200_000);
  assert.equal(conversion, null);
  assert.throws(
    () => compareStoredOffers(stored('A', 'INR', 1), stored('B', 'USD', 1)),
    /different currencies/,
  );
  // A supplied rate is never silently ignored, even same-currency.
  assert.throws(
    () =>
      compareStoredOffers(stored('A', 'INR', 1), stored('B', 'INR', 1), {
        rate: 80,
        date: '2026-12-01',
        source: 'Candidate note',
      }),
    /not needed/,
  );
});

test('explicit dated FX converts the second offer into the first currency (15.02)', () => {
  // 1 USD = 80 INR, supplied by the candidate: B is (10,000 + 100,000
  // variable) USD = 8,800,000 INR against A's 1,000,000 INR.
  const { comparison, conversion } = compareStoredOffers(
    stored('A', 'INR', 900_000),
    stored('B', 'USD', 10_000),
    { rate: 80, date: '2026-12-01', source: 'Candidate note' },
  );
  assert.equal(comparison.b.currency, 'INR');
  assert.equal(comparison.b.totalCtc, 8_800_000);
  assert.equal(comparison.ctcDelta, 7_800_000);
  assert.deepEqual(conversion, {
    fromCurrency: 'USD',
    toCurrency: 'INR',
    rate: 80,
    date: '2026-12-01',
    source: 'Candidate note',
    suppliedBy: 'candidate',
  });
});

test('FX query requires rate, date and source together, valid and not future (15.02)', () => {
  assert.equal(offerFxQuerySchema.parse({}), undefined);
  assert.deepEqual(
    offerFxQuerySchema.parse({ fxRate: '80.5', fxDate: '2026-12-01', fxSource: ' Bank quote ' }),
    { rate: 80.5, date: '2026-12-01', source: 'Bank quote' },
  );
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  for (const bad of [
    { fxRate: '80' },
    { fxRate: '80', fxDate: '2026-12-01' },
    { fxDate: '2026-12-01', fxSource: 'Note' },
    { fxRate: '0', fxDate: '2026-12-01', fxSource: 'Note' },
    { fxRate: '-80', fxDate: '2026-12-01', fxSource: 'Note' },
    { fxRate: 'abc', fxDate: '2026-12-01', fxSource: 'Note' },
    { fxRate: '80', fxDate: tomorrow, fxSource: 'Note' },
    { fxRate: '80', fxDate: '2026-02-30', fxSource: 'Note' },
    { fxRate: '80', fxDate: '2026-12-01', fxSource: 'x'.repeat(81) },
    { fxRate: '80', fxDate: '2026-12-01', fxSource: '   ' },
  ]) {
    assert.equal(offerFxQuerySchema.safeParse(bad).success, false, JSON.stringify(bad));
  }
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
    leadId: null,
    decisionStatus: 'negotiating' as const,
    decisionDeadline: '2026-12-27',
    negotiationNote: 'Asked about joining date',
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
  // Non-finite inputs are unknown, never NaN/Infinity guidance.
  const nonFinite = negotiationGuidance(offer.components, offer.breakdown, {
    currentTotalCtc: Number.POSITIVE_INFINITY,
    targetTotalCtc: Number.POSITIVE_INFINITY,
    competingTotalCtc: Number.NaN,
  });
  assert.equal(nonFinite.hikePercent, null);
  assert.equal(nonFinite.gapToTarget, null);
  assert.equal(nonFinite.gapToCompeting, null);
  assert.ok(
    ![...nonFinite.observations, ...nonFinite.talkingPoints].some((line) =>
      /NaN|Infinity/.test(line),
    ),
  );
});

test('offer decision tracking validates status, real deadline dates and note bounds', () => {
  const parsed = offerCreateSchema.parse({
    label: 'Example Health',
    components: { baseSalary: 900_000 },
    leadId: '00000000-0000-4000-8000-000000000003',
    decisionStatus: 'negotiating',
    decisionDeadline: '2027-01-15',
    negotiationNote: '  Asked for a later joining date  ',
  });
  assert.equal(parsed.decisionStatus, 'negotiating');
  assert.equal(parsed.negotiationNote, 'Asked for a later joining date');
  for (const bad of [
    { decisionStatus: 'hired' },
    { decisionDeadline: '2027-02-30' },
    { decisionDeadline: '15-01-2027' },
    { leadId: 'not-a-uuid' },
    { negotiationNote: 'x'.repeat(1001) },
  ]) {
    assert.equal(
      offerCreateSchema.safeParse({ label: 'A', components: { baseSalary: 1 }, ...bad }).success,
      false,
      JSON.stringify(bad),
    );
  }
  // Explicit null clears a deadline/lead; an empty patch is still refused.
  assert.deepEqual(offerPatchSchema.parse({ decisionDeadline: null, leadId: null }), {
    decisionDeadline: null,
    leadId: null,
  });
  assert.equal(offerPatchSchema.safeParse({}).success, false);
});

test('deadline state is computed from the captured date and never invented', () => {
  const today = '2026-12-20';
  const state = (decisionStatus: 'pending' | 'accepted', decisionDeadline: string | null) =>
    offerDeadlineState({ decisionStatus, decisionDeadline }, today);
  assert.equal(state('pending', null), 'none');
  assert.equal(state('pending', '2026-12-19'), 'overdue');
  assert.equal(state('pending', '2026-12-20'), 'due-today');
  assert.equal(state('pending', '2026-12-27'), 'due-soon');
  assert.equal(state('pending', '2026-12-28'), 'open');
  assert.equal(state('accepted', '2026-12-19'), 'decided');
  const withState = offerWithBreakdown(
    { ...stored('A', 'INR', 900_000), decisionDeadline: '2026-12-21' },
    today,
  );
  assert.equal(withState.deadlineState, 'due-soon');
});
