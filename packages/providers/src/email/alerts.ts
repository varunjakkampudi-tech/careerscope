/**
 * Shared job-alert email extraction for the Gmail and Outlook parsers.
 *
 * Alert bodies are untrusted HTML from a mailbox, so extraction is fail-closed:
 * only mail from a known alert sender domain is read, only canonical https job
 * links on a recognised board survive, and tracking redirects and look-alike
 * hosts are dropped. Nothing here connects to a mailbox; each parser supplies
 * the sender address and HTML bodies its own message shape carries.
 */

import type { RawJob, SourceId } from '@careerscope/shared';
import { parse, serialize } from 'parse5';
import { htmlToText } from '../html.js';

/** Only mail from these sender domains is parsed; everything else is ignored. */
export const ALERT_SENDER_DOMAINS = [
  'linkedin.com',
  'naukri.com',
  'indeed.com',
  'indeedmail.com',
] as const;

/** True for the domain itself or a subdomain; a plain suffix test would accept look-alike hosts such as `evillinkedin.com`. */
export function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/**
 * True when a sender address (bare or `Name <address>`) is on a known alert
 * sender domain. A display name claiming a board never substitutes for the
 * address domain.
 */
export function isAlertSender(value: string): boolean {
  const sender = /(?:<|^|\s)[^<>\s@]+@([^<>\s]+)>?\s*$/.exec(value.trim())?.[1]?.toLowerCase();
  return Boolean(sender && ALERT_SENDER_DOMAINS.some((domain) => hostMatches(sender, domain)));
}

/**
 * Canonicalises a link from an alert email to a job page on a known board, or returns null.
 * Accepts only https links with no credentials or port and a recognised path shape, and rebuilds the
 * URL from the extracted id, so tracking redirects and look-alike links are dropped.
 */
export function jobLink(value: string): { url: string; publisher: string; id: string } | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const host = url.hostname.toLowerCase();
    if (hostMatches(host, 'linkedin.com')) {
      const id = /\/jobs\/view\/(?:[^/]*-)?(\d+)\/?$/.exec(url.pathname)?.[1];
      if (id)
        return { url: `https://www.linkedin.com/jobs/view/${id}/`, publisher: 'LinkedIn', id };
    }
    if (hostMatches(host, 'naukri.com') && url.pathname.startsWith('/job-listings-')) {
      const id = /-(\d{8,})\/?$/.exec(url.pathname)?.[1];
      if (id) return { url: `${url.origin}${url.pathname}`, publisher: 'Naukri', id };
    }
    if (
      hostMatches(host, 'indeed.com') &&
      ['/viewjob', '/rc/clk', '/pagead/clk'].includes(url.pathname)
    ) {
      const id = url.searchParams.get('jk');
      if (id && /^[a-z0-9]+$/i.test(id)) {
        return { url: `https://www.indeed.com/viewjob?jk=${id}`, publisher: 'Indeed', id };
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Extracts job cards from alert HTML bodies, attributing them to `source`.
 * Results are de-duplicated by canonical link, and every card stays a
 * low-confidence snippet: an alert email carries only a teaser, never a full
 * description.
 */
type Node = {
  nodeName: string;
  tagName?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: Node[];
  parentNode?: Node;
  value?: string;
};
const REMOVED = new Set(['script', 'style', 'footer', 'blockquote']);
function prune(node: Node): void {
  if (!node.childNodes) return;
  node.childNodes = node.childNodes.filter((c) => !REMOVED.has(c.tagName ?? ''));
  for (const c of node.childNodes) {
    c.parentNode = node;
    prune(c);
  }
}
function walk(node: Node, out: Node[] = []): Node[] {
  out.push(node);
  for (const c of node.childNodes ?? []) walk(c, out);
  return out;
}
function textOf(node: Node): string {
  if (node.nodeName === '#text') return node.value ?? '';
  return (node.childNodes ?? []).map(textOf).join('');
}
function attr(node: Node, name: string): string {
  return node.attrs?.find((a) => a.name === name)?.value ?? '';
}

export function parseAlertHtml(bodies: readonly string[], source: SourceId): RawJob[] {
  const jobs = new Map<string, RawJob>();
  for (const html of bodies) {
    const document = parse(html) as unknown as Node;
    prune(document);
    const anchors = walk(document).filter((n) => n.tagName === 'a' && attr(n, 'href'));
    for (const anchor of anchors) {
      const link = jobLink(attr(anchor, 'href'));
      if (!link || jobs.has(link.url)) continue;
      const titleText = textOf(anchor).replace(/\s+/g, ' ').trim();
      if (
        titleText.length < 4 ||
        /^(view|apply|see|explore|click|learn|more|job details)\b/i.test(titleText)
      )
        continue;
      let card = anchor.parentNode ?? anchor;
      for (let depth = 0; depth < 6; depth += 1) {
        const parent = card.parentNode;
        if (
          !parent ||
          parent.tagName === 'body' ||
          parent.tagName === 'html' ||
          ['tr', 'li', 'article'].includes(card.tagName ?? '')
        )
          break;
        const targets = new Set(
          walk(parent)
            .filter((n) => n.tagName === 'a' && attr(n, 'href'))
            .map((child) => jobLink(attr(child, 'href'))?.url)
            .filter(Boolean),
        );
        if (targets.size !== 1) break;
        card = parent;
      }
      const lines = htmlToText(serialize(card as never))
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const combined = /^(.+?)\s+(?:at|@)\s+(.+)$/i.exec(titleText);
      const title = combined?.[1] ?? titleText;
      const titleIndex = lines.findIndex((line) => line === titleText);
      const companyName =
        combined?.[2] ??
        lines.find((line) => /^company\s*:/i.test(line))?.replace(/^company\s*:\s*/i, '') ??
        (titleIndex >= 0 ? lines[titleIndex + 1] : undefined);
      if (
        !companyName ||
        companyName.length > 160 ||
        /^(view|apply|see|unsubscribe|http|\d|location\s*:)\b/i.test(companyName)
      )
        continue;
      const location = lines
        .find((line) => /^location\s*:/i.test(line))
        ?.replace(/^location\s*:\s*/i, '');
      const salary = lines.find((line) => /^(salary|package|ctc)\s*:/i.test(line));
      jobs.set(link.url, {
        source,
        sourceJobId: `${link.publisher.toLowerCase()}:${link.id}`,
        title,
        companyName,
        ...(location ? { location } : {}),
        ...(salary ? { salaryRaw: salary.replace(/^[^:]+:\s*/, '') } : {}),
        description: lines.slice(0, 40).join('\n').slice(0, 6000),
        hasFullDescription: false,
        applyUrl: link.url,
        sourceUrl: link.url,
        sourcePublisher: link.publisher,
      });
    }
  }
  return [...jobs.values()];
}
