import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { readResumePreviewPdf } from './resume-preview-bytes';

const encode = (value: string) => new TextEncoder().encode(value);

function fixture(chunks: string[], headers?: Record<string, string>) {
  const cancel = mock.fn();
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks.shift();
      if (chunk === undefined) controller.close();
      else controller.enqueue(encode(chunk));
    },
    cancel,
  });
  const response = new Response(body, {
    headers: { 'Content-Type': 'application/pdf', ...headers },
  });
  return { response, cancel };
}

describe('readResumePreviewPdf', () => {
  it('reads a split PDF signature at the exact byte budget', async () => {
    const { response } = fixture(['%P', 'DF-', '1.7']);
    assert.deepEqual(
      await readResumePreviewPdf(response, new AbortController().signal, 8),
      encode('%PDF-1.7'),
    );
  });

  for (const headers of [{}, { 'Content-Length': '5' }] as Record<string, string>[])
    it('bounds decoded bytes even with misleading headers', async () => {
      const { response, cancel } = fixture(['%PDF-', 'extra', 'padding', 'end'], headers);
      await assert.rejects(
        readResumePreviewPdf(response, new AbortController().signal, 6),
        /byte budget/,
      );
      assert.equal(cancel.mock.callCount(), 1);
    });

  it('cancels and rejects a declared oversized body or unexpected media type', async () => {
    for (const headers of [{ 'Content-Length': '9' }, { 'Content-Type': 'text/html' }] as Record<
      string,
      string
    >[]) {
      const { response, cancel } = fixture(['%PDF-', 'end'], headers);
      await assert.rejects(
        readResumePreviewPdf(response, new AbortController().signal, 8),
        /unavailable/,
      );
      assert.equal(cancel.mock.callCount(), 1);
    }
  });

  it('rejects an invalid header, even under the byte budget', async () => {
    const { response } = fixture(['hello']);
    await assert.rejects(
      readResumePreviewPdf(response, new AbortController().signal, 8),
      /unavailable/,
    );
  });

  it('cancels a pending read and discards accumulated bytes on close', async () => {
    const abort = new AbortController();
    const cancel = mock.fn();
    const entered = Promise.withResolvers<void>();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(encode('%PDF-'));
      },
      pull() {
        entered.resolve();
      },
      cancel,
    });
    const response = new Response(body, { headers: { 'Content-Type': 'application/pdf' } });
    const read = readResumePreviewPdf(response, abort.signal, 8);
    await entered.promise;
    abort.abort();
    await assert.rejects(read, { name: 'AbortError' });
    assert.equal(cancel.mock.callCount(), 1);
    assert.equal(body.locked, false);
  });
});
