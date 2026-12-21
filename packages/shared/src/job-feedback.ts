/**
 * Reasons a candidate can give when flagging a job. Validated by the API and stored by `core`
 * as job feedback.
 */

import { z } from 'zod';

/** Allowed feedback reasons, in the order the UI offers them. */
export const jobFeedbackReasons = [
  'irrelevant',
  'duplicate',
  'incorrect',
  'unavailable',
  'suspicious',
] as const;

export const jobFeedbackReasonSchema = z.enum(jobFeedbackReasons);
export type JobFeedbackReason = z.infer<typeof jobFeedbackReasonSchema>;

/**
 * Only a suspicious-posting report enters the moderation queue. The other
 * reasons are personal relevance/quality signals for the candidate's own
 * view; routing them to moderators would flood the queue and treat a
 * preference as an accusation. A report alone never hides a posting: only
 * a moderator decision does that.
 */
export function jobFeedbackOpensModerationCase(reason: JobFeedbackReason): boolean {
  return reason === 'suspicious';
}
