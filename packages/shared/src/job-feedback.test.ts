import { describe, expect, it } from 'vitest';
import {
  jobFeedbackOpensModerationCase,
  jobFeedbackReasons,
  jobFeedbackReasonSchema,
} from './job-feedback.js';

describe('job feedback reasons', () => {
  it('offers the five candidate reason codes in UI order', () => {
    expect(jobFeedbackReasons).toEqual([
      'irrelevant',
      'duplicate',
      'incorrect',
      'unavailable',
      'suspicious',
    ]);
    for (const reason of jobFeedbackReasons)
      expect(jobFeedbackReasonSchema.parse(reason)).toBe(reason);
    expect(jobFeedbackReasonSchema.safeParse('spam').success).toBe(false);
  });

  it('routes only a suspicious-posting report to the moderation queue', () => {
    // Personal relevance/quality signals must not become moderator cases;
    // only the accusation-shaped reason does, and even that never hides a
    // posting without a moderator decision.
    expect(jobFeedbackReasons.filter(jobFeedbackOpensModerationCase)).toEqual(['suspicious']);
  });
});
