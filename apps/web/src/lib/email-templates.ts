/**
 * Stage email templates for a tracked application.
 *
 * The candidate copies, personalises and sends these themselves;
 * CareerScope never emails an employer on the candidate's behalf and
 * never applies automatically. Templates state only what the candidate
 * can truthfully fill in — no invented experience, dates or outcomes.
 */

export type EmailTemplateStage = 'saved' | 'applied' | 'interviewing' | 'offer' | 'other';

export function emailTemplateStage(status: string): EmailTemplateStage {
  if (
    status === 'saved' ||
    status === 'applied' ||
    status === 'interviewing' ||
    status === 'offer'
  ) {
    return status;
  }
  return 'other';
}

export function stageEmailTemplate(
  status: string,
  title: string,
  company: string,
): { subject: string; body: string } {
  const role = title.trim() || 'the role';
  const employer = company.trim() || 'your team';
  switch (emailTemplateStage(status)) {
    case 'saved':
      return {
        subject: `Interest in ${role} at ${employer}`,
        body: [
          'Hello,',
          '',
          `I am preparing my application for ${role} at ${employer}. Before I apply, could you confirm whether the role is still open and whether there is anything specific you would like applicants to highlight?`,
          '',
          'Thank you for your time.',
          '',
          'Best regards,',
          '[Your name]',
        ].join('\n'),
      };
    case 'applied':
      return {
        subject: `Following up on my application for ${role}`,
        body: [
          'Hello,',
          '',
          `I recently applied for ${role} at ${employer} and wanted to confirm my application was received. I remain very interested in the role and would welcome the chance to discuss how my experience fits.`,
          '',
          'Please let me know if any additional information would be helpful.',
          '',
          'Best regards,',
          '[Your name]',
        ].join('\n'),
      };
    case 'interviewing':
      return {
        subject: `Thank you — ${role} interview`,
        body: [
          'Hello,',
          '',
          `Thank you for speaking with me about ${role} at ${employer}. I enjoyed learning more about the team and the work, and the conversation strengthened my interest in the role.`,
          '',
          'Please let me know if there is anything further you would like from me.',
          '',
          'Best regards,',
          '[Your name]',
        ].join('\n'),
      };
    case 'offer':
      return {
        subject: `Questions about the ${role} offer`,
        body: [
          'Hello,',
          '',
          `Thank you for the offer for ${role} at ${employer}. I am reviewing the details carefully and would appreciate clarification on the points below before I respond by the date you mentioned:`,
          '',
          '- [Your question]',
          '',
          'Thank you again for the opportunity.',
          '',
          'Best regards,',
          '[Your name]',
        ].join('\n'),
      };
    default:
      return {
        subject: `Regarding ${role} at ${employer}`,
        body: [
          'Hello,',
          '',
          `I am writing regarding ${role} at ${employer}. [Add the specific reason for your message.]`,
          '',
          'Thank you for your time.',
          '',
          'Best regards,',
          '[Your name]',
        ].join('\n'),
      };
  }
}
