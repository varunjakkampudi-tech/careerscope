/**
 * Deep link for an application-reminder notification (9.10): saved leads
 * open in Saved, applied/interviewing (and later application statuses) in
 * Applications. Unknown/absent status falls back to Saved.
 */
export function notificationLeadHref(leadId: string, status: string | undefined): string {
  const applications = ['applied', 'interviewing', 'offer', 'rejected', 'withdrawn'];
  const base = status && applications.includes(status) ? '/applications' : '/saved';
  return `${base}?lead=${encodeURIComponent(leadId)}`;
}
