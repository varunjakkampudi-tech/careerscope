/**
 * Deep link for a lead notification (9.10): saved/archived leads open in
 * Saved, applied/interviewing (and later application statuses) in
 * Applications. An explicit status always wins. Interview reminders carry
 * no status in their payload, and an interview belongs to the application
 * workflow, so they open in Applications instead of landing on the Saved
 * shortlist; any other unknown/absent status falls back to Saved.
 */
export function notificationLeadHref(
  leadId: string,
  status: string | undefined,
  kind?: string,
): string {
  const applications = ['applied', 'interviewing', 'offer', 'rejected', 'withdrawn'];
  const base =
    status && applications.includes(status)
      ? '/applications'
      : !status && kind === 'interview'
        ? '/applications'
        : '/saved';
  return `${base}?lead=${encodeURIComponent(leadId)}`;
}
