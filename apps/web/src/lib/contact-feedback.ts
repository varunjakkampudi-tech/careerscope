export const contactCategories = ['question', 'feedback', 'problem', 'accessibility'] as const;
export type ContactCategory = (typeof contactCategories)[number];

const subjectByCategory: Record<ContactCategory, string> = {
  question: 'Question',
  feedback: 'Feedback',
  problem: 'Problem report',
  accessibility: 'Accessibility feedback',
};

export const CONTACT_EMAIL = 'admin@careerscope.tech';
export const CONTACT_MESSAGE_MAX = 2000;

/**
 * Builds a mailto link for the public contact composer (18.05). Nothing is
 * collected or stored by CareerScope: the visitor's own mail client opens
 * with a structured subject/body they can review and send themselves.
 */
export function buildContactMailto(category: ContactCategory, message: string): string {
  const trimmed = message.trim().slice(0, CONTACT_MESSAGE_MAX);
  if (!trimmed) throw new Error('message is required');
  const subject = `[CareerScope] ${subjectByCategory[category]}`;
  const body = `${trimmed}\n\n--\nSent from the CareerScope contact page. Please do not include passwords or one-time codes.`;
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
