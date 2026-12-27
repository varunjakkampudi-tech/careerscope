import { describe, expect, it, vi } from 'vitest';
import { collect, context, query } from '../harness.fixtures.js';
import {
  createOutlookProvider,
  MAX_OUTLOOK_BODY_CHARS,
  OUTLOOK_UNAVAILABLE_REASON,
  parseOutlookMessage,
  type OutlookMessage,
} from './outlook.js';

const html = `<table>
  <tr><td><a href="https://www.linkedin.com/jobs/view/1234567890/?trackingId=private">Senior Engineer</a>
    <p>Acme</p><p>Location: Bengaluru</p><p>Salary: 30 LPA</p><p>React, TypeScript; 5+ years</p>
    <a href="https://www.linkedin.com/jobs/view/1234567890/">Apply now</a></td></tr>
  <tr><td><a href="https://www.naukri.com/job-listings-platform-engineer-beta-123456789012">Platform Engineer at Beta</a>
    <p>Location: Hyderabad</p><p>Python, AWS</p></td></tr>
  </table><p>Private account footer</p><a href="https://example.com/unsubscribe">Unsubscribe</a>`;

function message(overrides: Partial<OutlookMessage> = {}): OutlookMessage {
  return {
    id: 'message-1',
    receivedDateTime: '2026-09-08T08:00:00Z',
    from: { emailAddress: { name: 'Job alerts', address: 'jobs-noreply@linkedin.com' } },
    body: { contentType: 'html', content: html },
    hasAttachments: false,
    ...overrides,
  };
}

describe('Outlook alert parsing', () => {
  it('extracts digest jobs as outlook snippets with tracking stripped', () => {
    const jobs = parseOutlookMessage(message());
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      source: 'outlook',
      sourcePublisher: 'LinkedIn',
      sourceJobId: 'linkedin:1234567890',
      title: 'Senior Engineer',
      companyName: 'Acme',
      location: 'Bengaluru',
      salaryRaw: '30 LPA',
      applyUrl: 'https://www.linkedin.com/jobs/view/1234567890/',
      hasFullDescription: false,
    });
    expect(jobs[0]?.description).not.toContain('Python');
    expect(jobs[0]?.description).not.toContain('Private account');
    expect(jobs[1]).toMatchObject({
      source: 'outlook',
      title: 'Platform Engineer',
      companyName: 'Beta',
    });
    expect(jobs[0]?.postedAt).toBeUndefined();
  });

  it('ignores unrelated mail, look-alike senders and display-name spoofing', () => {
    const from = (address: string, name = 'Job alerts') => ({
      from: { emailAddress: { name, address } },
    });
    expect(parseOutlookMessage(message(from('friend@example.com')))).toEqual([]);
    expect(parseOutlookMessage(message(from('alerts@linkedin.com.evil.test')))).toEqual([]);
    expect(parseOutlookMessage(message(from('alerts@evillinkedin.com')))).toEqual([]);
    // A display name claiming a board never substitutes for the address domain.
    expect(parseOutlookMessage(message(from('attacker@example.com', 'LinkedIn')))).toEqual([]);
    expect(parseOutlookMessage(message({ from: undefined, sender: undefined }))).toEqual([]);
  });

  it('rejects an on-behalf spoof where the actual sender is not allowlisted', () => {
    // Graph `sender` is the account that actually sent the message; `from`
    // is the principal it claims to act for. An attacker sending on behalf
    // of an allowlisted board must not inherit that board's trust.
    expect(
      parseOutlookMessage(
        message({
          from: { emailAddress: { address: 'jobs-noreply@linkedin.com' } },
          sender: { emailAddress: { address: 'attacker@example.com' } },
        }),
      ),
    ).toEqual([]);
    expect(
      parseOutlookMessage(
        message({
          from: { emailAddress: { address: 'jobs-noreply@linkedin.com' } },
          sender: { emailAddress: { address: 'alerts@linkedin.com.evil.test' } },
        }),
      ),
    ).toEqual([]);
  });

  it('bases trust on the actual sender, preserving same-sender and no-sender mail', () => {
    // The actual sender is allowlisted even though the principal it sent
    // on behalf of is not: attribution follows who really sent the mail.
    expect(
      parseOutlookMessage(
        message({
          from: { emailAddress: { address: 'attacker@example.com' } },
          sender: { emailAddress: { address: 'jobs-noreply@linkedin.com' } },
        }),
      ),
    ).toHaveLength(2);
    // Same sender and principal: the ordinary legitimate alert.
    expect(
      parseOutlookMessage(
        message({
          from: { emailAddress: { address: 'jobs-noreply@linkedin.com' } },
          sender: { emailAddress: { address: 'jobs-noreply@linkedin.com' } },
        }),
      ),
    ).toHaveLength(2);
    // No sender at all: `from` alone decides, as before.
    expect(parseOutlookMessage(message({ sender: undefined }))).toHaveLength(2);
    expect(
      parseOutlookMessage(
        message({
          from: { emailAddress: { address: 'attacker@example.com' } },
          sender: undefined,
        }),
      ),
    ).toEqual([]);
    // A sender field with no address is no sender, so `from` decides.
    expect(
      parseOutlookMessage(
        message({
          from: { emailAddress: { address: 'jobs-noreply@linkedin.com' } },
          sender: { emailAddress: { name: 'Job alerts' } },
        }),
      ),
    ).toHaveLength(2);
    // And a principal with no address does not block an allowlisted sender.
    expect(
      parseOutlookMessage(
        message({
          from: { emailAddress: { name: 'Job alerts' } },
          sender: { emailAddress: { address: 'jobs-noreply@linkedin.com' } },
        }),
      ),
    ).toHaveLength(2);
  });

  it('reads only bounded HTML bodies and never attachments', () => {
    expect(parseOutlookMessage(message({ body: { contentType: 'text', content: html } }))).toEqual(
      [],
    );
    expect(parseOutlookMessage(message({ body: { contentType: 'html', content: '' } }))).toEqual(
      [],
    );
    expect(parseOutlookMessage(message({ body: undefined }))).toEqual([]);
    expect(
      parseOutlookMessage(
        message({
          body: { contentType: 'html', content: html + 'x'.repeat(MAX_OUTLOOK_BODY_CHARS) },
        }),
      ),
    ).toEqual([]);
    // Attachments live outside the body in Graph and are never consulted:
    // flagging them changes nothing about what the body yields.
    expect(parseOutlookMessage(message({ hasAttachments: true }))).toHaveLength(2);
  });

  it('drops unsafe or unrelated links exactly like the Gmail parser', () => {
    const body = `<a href="http://linkedin.com/jobs/view/123/">Engineer</a>
      <a href="https://linkedin.com.evil.test/jobs/view/123/">Engineer</a>
      <a href="javascript:alert(1)">Engineer</a>
      <a href="https://www.linkedin.com/feed/">Engineer</a>`;
    expect(parseOutlookMessage(message({ body: { contentType: 'html', content: body } }))).toEqual(
      [],
    );
  });
});

describe('Outlook provider', () => {
  it('is always unavailable and search yields nothing without any network use', async () => {
    const provider = createOutlookProvider();
    expect(provider.id).toBe('outlook');
    expect(provider.kind).toBe('email');
    expect(provider.unavailableReason).toBe(OUTLOOK_UNAVAILABLE_REASON);
    const fetch = vi.fn();
    expect(await collect(provider.search(query(), context(fetch)))).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });
});
