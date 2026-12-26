/**
 * Gmail job-alert provider: reads recent alert emails from LinkedIn, Naukri and Indeed through the
 * Gmail API (read-only) and extracts job cards. Plugs into `JobProvider` in `types.ts`.
 *
 * Card extraction itself is shared with the Outlook parser in `alerts.ts`;
 * this module owns only the Gmail message shape and the Gmail API walk. The
 * provider stays unavailable until OAuth credentials exist, and live
 * per-user access remains gated on restricted-scope verification.
 */

import type { RawJob } from '@careerscope/shared';
import { OAuth2Client } from 'google-auth-library';
import { ALERT_SENDER_DOMAINS, isAlertSender, parseAlertHtml } from './alerts.js';
import { isAbortError } from '../http.js';
import type { JobProvider } from '../types.js';

export { jobLink } from './alerts.js';

/** A Gmail MIME part; parts nest, and attachments carry a `filename`. */
interface MessagePart {
  mimeType?: string;
  filename?: string;
  body?: { data?: string };
  parts?: MessagePart[];
  headers?: { name: string; value: string }[];
}

/** A message from `users.messages.get` with `format=full`. `internalDate` is epoch milliseconds as a string. */
export interface GmailMessage {
  id: string;
  internalDate?: string;
  payload?: MessagePart;
}

/** `accessToken` and `now` exist so tests can avoid OAuth and the clock. */
interface GmailOptions {
  credentials?: Readonly<Record<string, string | undefined>>;
  now?: () => number;
  accessToken?: () => Promise<string>;
}

const API = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
const KEYS = ['GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN'] as const;

/** Decoded text of every non-attachment part with the given MIME type, depth first. */
function bodies(part: MessagePart | undefined, mimeType: string): string[] {
  if (!part || part.filename) return [];
  const own =
    part.mimeType === mimeType && part.body?.data
      ? [Buffer.from(part.body.data, 'base64url').toString('utf8')]
      : [];
  return [...own, ...(part.parts ?? []).flatMap((child) => bodies(child, mimeType))];
}

/**
 * One identity header (`From` or `Sender`) reduced to a single address.
 * `absent` means no header carried a value, `address` means every value
 * named the same single mailbox, and `conflicting` means the values
 * disagree, name several mailboxes, or cannot be read as an address at
 * all, so no identity can be trusted from them.
 */
type HeaderIdentity =
  { kind: 'absent' } | { kind: 'address'; value: string } | { kind: 'conflicting' };

function headerIdentity(
  headers: { name: string; value: string }[] | undefined,
  name: string,
): HeaderIdentity {
  const values = (headers ?? [])
    .filter((header) => header.name.trim().toLowerCase() === name)
    .map((header) => header.value.trim())
    .filter(Boolean);
  if (values.length === 0) return { kind: 'absent' };
  const addresses = new Set<string>();
  for (const value of values) {
    // Every address-shaped token counts, including one in a display name:
    // a display name carrying one mailbox while the angle address carries
    // another names two mailboxes, and picking either one would let the
    // other borrow or hide trust.
    const found = value.match(/[^\s<>,;"]+@[^\s<>,;"]+/g) ?? [];
    if (found.length === 0) return { kind: 'conflicting' };
    for (const address of found) addresses.add(address.toLowerCase().replace(/\.+$/, ''));
  }
  // Duplicate headers naming the same mailbox are one identity; duplicates
  // naming different mailboxes are ambiguous whichever one came first, so
  // neither may pass as the allowlisted identity.
  if (addresses.size !== 1) return { kind: 'conflicting' };
  return { kind: 'address', value: values[0] ?? '' };
}

/**
 * Extracts job cards from one alert email. The trusted address domain must
 * be a known alert sender; mail from anywhere else yields no jobs.
 */
export function parseGmailMessage(message: GmailMessage): RawJob[] {
  const headers = message.payload?.headers;
  const from = headerIdentity(headers, 'from');
  const sender = headerIdentity(headers, 'sender');
  // A conflicting `From` or `Sender` is ambiguous mail and fails closed,
  // even when one of the named mailboxes is allowlisted.
  if (from.kind === 'conflicting' || sender.kind === 'conflicting') return [];
  // `Sender` is the account that actually sent the message and wins
  // outright; `From` is the principal it may have sent on behalf of, so it
  // is only a fallback when no `Sender` header is present. Trusting `From`
  // first would let an unknown actual sender borrow an allowlisted
  // on-behalf identity, so a present-but-untrusted `Sender` fails closed
  // rather than falling back.
  const trusted =
    sender.kind === 'address' ? sender.value : from.kind === 'address' ? from.value : '';
  if (!isAlertSender(trusted)) return [];
  return parseAlertHtml(bodies(message.payload, 'text/html'), 'gmail');
}

/**
 * Gmail provider. It is unavailable until the three OAuth variables are set. Scans at most 200
 * messages per run and never throws for a single unreadable message.
 */
export function createGmailProvider(options: GmailOptions = {}): JobProvider {
  const credentials = options.credentials ?? {};
  const missing = KEYS.filter((key) => !credentials[key]?.trim());
  const auth = new OAuth2Client({
    clientId: credentials.GMAIL_CLIENT_ID,
    clientSecret: credentials.GMAIL_CLIENT_SECRET,
    transporterOptions: { timeout: 20_000 },
  });
  auth.setCredentials({ refresh_token: credentials.GMAIL_REFRESH_TOKEN });

  return {
    id: 'gmail',
    kind: 'email',
    label: 'Gmail job alerts',
    credential: { required: true, names: [...KEYS], configured: missing.length === 0 },
    unavailableReason: missing.length
      ? `Set ${missing.join(', ')} with Gmail read-only access`
      : null,
    async *search(query, ctx) {
      if (missing.length || ctx.signal?.aborted) return;
      try {
        const token = options.accessToken
          ? await options.accessToken()
          : (await auth.getAccessToken()).token;
        if (!token) throw new Error('No access token');
        const request = {
          headers: { authorization: `Bearer ${token}` },
          noCache: true,
          signal: ctx.signal,
        };
        const after = Math.floor(
          ((options.now?.() ?? Date.now()) - query.postedWithinDays * 86_400_000) / 1000,
        );
        // Exclude trash, spam, sent and drafts so only inbound alerts are read.
        const search = `after:${after} {${ALERT_SENDER_DOMAINS.map((domain) => `from:${domain}`).join(' ')}} -in:trash -in:spam -in:sent -in:drafts`;
        const seen = new Set<string>();
        let pageToken: string | undefined;
        let scanned = 0;
        let yielded = 0;
        do {
          if (ctx.signal?.aborted) return;
          const url = new URL(API);
          url.searchParams.set('q', search);
          // Page size shrinks near the 200-message scan cap so the cap is exact.
          url.searchParams.set('maxResults', String(Math.min(50, 200 - scanned)));
          if (pageToken) url.searchParams.set('pageToken', pageToken);
          const page = await ctx.http.getJson<{
            messages?: { id: string }[];
            nextPageToken?: string;
          }>(url.href, request);
          for (const entry of page.messages ?? []) {
            if (ctx.signal?.aborted || yielded >= query.maxResults) return;
            scanned += 1;
            try {
              const message = await ctx.http.getJson<GmailMessage>(
                `${API}/${encodeURIComponent(entry.id)}?format=full`,
                request,
              );
              // Re-check the cutoff against the message's own timestamp rather than relying only on the query.
              if (Number(message.internalDate) < after * 1000) continue;
              for (const job of parseGmailMessage(message)) {
                if (seen.has(job.sourceJobId)) continue;
                seen.add(job.sourceJobId);
                yield job;
                yielded += 1;
                if (yielded >= query.maxResults) return;
              }
            } catch (error) {
              if (ctx.signal?.aborted || isAbortError(error)) return;
              ctx.log?.({
                level: 'warn',
                source: 'gmail',
                message: 'Could not read one job-alert email; continuing.',
              });
            }
          }
          pageToken = page.nextPageToken;
        } while (pageToken && scanned < 200);
        ctx.log?.({
          level: 'info',
          source: 'gmail',
          message: `Read ${scanned} recent alerts; extracted ${yielded} jobs. Email snippets are capped at 80% match.${pageToken ? ' Reached the 200-message scan limit.' : ''}`,
        });
      } catch (error) {
        if (ctx.signal?.aborted || isAbortError(error)) return;
        // A fixed message on purpose: the underlying error can contain tokens or request details.
        throw new Error(
          'Gmail could not be read. Check Gmail API access and GMAIL OAuth credentials with gmail.readonly permission.',
        );
      }
    },
  };
}
