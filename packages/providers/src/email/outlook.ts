/**
 * Outlook job-alert parsing (12.13), offline only.
 *
 * This module understands the Microsoft Graph message shape and extracts the
 * same job cards as the Gmail parser, through the shared extraction in
 * `alerts.ts`. It deliberately has no mailbox client, no OAuth flow and no
 * credential handling: connecting a real Outlook mailbox needs Microsoft
 * publisher verification, approved legal pages and recorded permitted-use
 * evidence first, so the provider below is always unavailable and its search
 * yields nothing. The parser exists so that boundary can be reviewed and
 * tested with synthetic fixtures before any of those gates clear.
 */

import type { RawJob } from '@careerscope/shared';
import { isAlertSender, parseAlertHtml } from './alerts.js';
import type { JobProvider } from '../types.js';

/** A Microsoft Graph `message` resource, narrowed to the fields parsing reads. */
export interface OutlookMessage {
  id: string;
  receivedDateTime?: string;
  /** Principal the message claims to be from; a delegate may send for it. */
  from?: { emailAddress?: { name?: string; address?: string } };
  /** Account that actually sent the message; differs from `from` on behalf sends. */
  sender?: { emailAddress?: { name?: string; address?: string } };
  body?: { contentType?: string; content?: string };
  hasAttachments?: boolean;
}

/**
 * Alert bodies larger than this are refused whole rather than parsed
 * partially: a genuine job-alert digest is far smaller, and an oversized
 * body is untrusted input that should not reach the HTML parser unbounded.
 */
export const MAX_OUTLOOK_BODY_CHARS = 1_000_000;

/** Why the Outlook provider can never run in its current state. */
export const OUTLOOK_UNAVAILABLE_REASON =
  'Outlook job alerts are not connected. Publisher verification, approved legal pages and permitted-use evidence are required before any mailbox access.';

/**
 * Extracts job cards from one Outlook alert message. The sender address
 * domain must be a known alert sender, the body must be HTML within the size
 * cap, and anything else yields no jobs. Attachments are never read; Graph
 * keeps them outside `body`, and this parser only ever looks at `body`.
 */
export function parseOutlookMessage(message: OutlookMessage): RawJob[] {
  // `sender` is the account that actually sent the message and wins
  // outright; `from` is the principal it may have sent on behalf of, so it
  // is only a fallback when `sender` carries no address. Trusting `from`
  // first would let an unknown actual sender borrow an allowlisted
  // on-behalf identity, so a present-but-untrusted `sender` fails closed
  // rather than falling back.
  const address = message.sender?.emailAddress?.address || message.from?.emailAddress?.address;
  if (!address || !isAlertSender(address)) return [];
  const body = message.body;
  if (!body || body.contentType?.toLowerCase() !== 'html' || !body.content) return [];
  if (body.content.length > MAX_OUTLOOK_BODY_CHARS) return [];
  return parseAlertHtml([body.content], 'outlook');
}

/**
 * Outlook provider placeholder for the registry: listed so the source is
 * visible with an honest unavailable reason, never runnable. It accepts no
 * credentials and makes no network request; enabling mailbox access is a
 * separate, gated change, not a configuration value.
 */
export function createOutlookProvider(): JobProvider {
  return {
    id: 'outlook',
    kind: 'email',
    label: 'Outlook job alerts',
    unavailableReason: OUTLOOK_UNAVAILABLE_REASON,
    async *search() {
      // Always unavailable: yields nothing, whatever the query or context.
    },
  };
}
