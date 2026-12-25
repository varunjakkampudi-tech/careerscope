import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterFollowUps,
  followUpActionKey,
  followUpPriorityCounts,
  followUpPriorityKey,
  type FollowUpItem,
} from './follow-ups.js';
import { parseApplicationAnalytics } from './api-schemas.js';

const item = (overrides: Partial<FollowUpItem>): FollowUpItem => ({
  leadId: 'lead-1',
  title: 'Frontend Engineer',
  company: 'Example',
  status: 'applied',
  action: 'follow_up_with_employer',
  dueAt: '2026-12-20T00:00:00.000Z',
  daysInStatus: 16,
  daysOverdue: 2,
  priority: 'low',
  ...overrides,
});

test('follow-up filter keeps API order and narrows by priority (9.10)', () => {
  const items = [
    item({ leadId: 'a', priority: 'high' }),
    item({ leadId: 'b', priority: 'low' }),
    item({ leadId: 'c', priority: 'high' }),
    item({ leadId: 'd', priority: 'medium' }),
  ];
  assert.deepEqual(
    filterFollowUps(items, 'all').map((entry) => entry.leadId),
    ['a', 'b', 'c', 'd'],
  );
  assert.deepEqual(
    filterFollowUps(items, 'high').map((entry) => entry.leadId),
    ['a', 'c'],
  );
  assert.deepEqual(filterFollowUps(items, 'low').length, 1);
  assert.deepEqual(followUpPriorityCounts(items), { high: 2, medium: 1, low: 1 });
});

test('unknown follow-up actions and priorities stay visible with generic labels (9.10)', () => {
  assert.equal(followUpActionKey('review_offer'), 'followUpActionReviewOffer');
  assert.equal(followUpActionKey('decide_or_apply'), 'followUpActionDecideOrApply');
  assert.equal(followUpActionKey('check_application_status'), 'followUpActionCheckStatus');
  assert.equal(followUpActionKey('follow_up_with_employer'), 'followUpActionWithEmployer');
  assert.equal(followUpActionKey('follow_up_after_interview'), 'followUpActionAfterInterview');
  assert.equal(followUpActionKey('something_new'), 'followUpActionGeneric');
  assert.equal(followUpPriorityKey('high'), 'followUpPriorityHigh');
  assert.equal(followUpPriorityKey('medium'), 'followUpPriorityMedium');
  assert.equal(followUpPriorityKey('low'), 'followUpPriorityLow');
  assert.equal(followUpPriorityKey('urgent'), 'followUpPriorityGeneric');
  // An unknown priority is counted nowhere but never removed from "all".
  const items = [item({ priority: 'urgent' })];
  assert.equal(filterFollowUps(items, 'all').length, 1);
  assert.deepEqual(followUpPriorityCounts(items), { high: 0, medium: 0, low: 0 });
});

test('analytics parser carries the follow-up queue and defaults older payloads (9.10)', () => {
  const base = {
    total: 1,
    funnel: [{ status: 'offer', count: 1 }],
    response: { acknowledged: 1, denominator: 1, fraction: 1 },
    medianDaysInCurrentStatus: 5,
    coverage: { withStatusChangedAt: 1, total: 1, fraction: 1 },
    stalled: 0,
    thresholds: { savedDays: 7, appliedInterviewingDays: 14 },
  };
  const parsed = parseApplicationAnalytics({
    ...base,
    followUps: {
      items: [
        {
          leadId: 'lead-9',
          title: 'Engineer',
          company: 'Example',
          status: 'offer',
          action: 'review_offer',
          dueAt: '2026-12-21T00:00:00.000Z',
          daysInStatus: 4,
          daysOverdue: 1,
          priority: 'high',
        },
      ],
      totalDue: 3,
      truncated: 2,
      excludedUndated: 1,
      byAction: { review_offer: 1 },
      thresholdsDays: { saved: 7, applied: 14, interviewing: 14, offer: 3 },
    },
  });
  assert.equal(parsed.followUps.totalDue, 3);
  assert.equal(parsed.followUps.truncated, 2);
  assert.equal(parsed.followUps.excludedUndated, 1);
  assert.equal(parsed.followUps.items[0]?.action, 'review_offer');

  const legacy = parseApplicationAnalytics(base);
  assert.deepEqual(legacy.followUps.items, []);
  assert.equal(legacy.followUps.totalDue, 0);
});
