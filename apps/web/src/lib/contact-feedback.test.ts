import assert from 'node:assert/strict';
import test from 'node:test';
import { buildContactMailto, CONTACT_MESSAGE_MAX } from './contact-feedback';

test('contact mailto is structured, encoded and addressed to the public mailbox', () => {
  const href = buildContactMailto('accessibility', 'The save button\nis hard to reach & label?');
  assert.ok(href.startsWith('mailto:admin@careerscope.tech?subject='));
  const url = new URL(href);
  assert.equal(url.searchParams.get('subject'), '[CareerScope] Accessibility feedback');
  assert.match(url.searchParams.get('body') ?? '', /hard to reach & label\?/);
  assert.match(url.searchParams.get('body') ?? '', /do not include passwords/);
});

test('contact mailto rejects empty messages and caps length', () => {
  assert.throws(() => buildContactMailto('question', '   '), /message is required/);
  const href = buildContactMailto('feedback', 'x'.repeat(CONTACT_MESSAGE_MAX + 500));
  const body = new URL(href).searchParams.get('body') ?? '';
  assert.ok(body.startsWith('x'.repeat(CONTACT_MESSAGE_MAX)));
  assert.ok(!body.includes('x'.repeat(CONTACT_MESSAGE_MAX + 1)));
});
