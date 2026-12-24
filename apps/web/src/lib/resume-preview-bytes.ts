/**
 * Read bytes for an explicitly opened PDF preview. The response is never
 * persisted. Bound the decoded stream independently of Content-Length, which
 * can be absent or describe compressed bytes.
 */
export async function readResumePreviewPdf(
  response: Response,
  signal: AbortSignal,
  maximumBytes: number,
): Promise<Uint8Array> {
  signal.throwIfAborted();
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 5)
    throw new RangeError('Invalid preview byte budget.');
  const body = response.body;
  const declaredLength = Number(response.headers.get('Content-Length'));
  if (
    !response.ok ||
    response.headers.get('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase() !==
      'application/pdf' ||
    !body ||
    declaredLength > maximumBytes
  ) {
    if (body) void body.cancel().catch(() => {});
    throw new Error('PDF preview is unavailable.');
  }

  const reader = body.getReader();
  const cancel = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      signal.throwIfAborted();
      const next = await reader.read();
      signal.throwIfAborted();
      if (next.done) break;
      if (next.value.byteLength > maximumBytes - total)
        throw new Error('PDF preview exceeds its byte budget.');
      if (next.value.byteLength) chunks.push(next.value);
      total += next.value.byteLength;
    }

    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    if (![37, 80, 68, 70, 45].every((byte, index) => bytes[index] === byte))
      throw new Error('PDF preview is unavailable.');
    return bytes;
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}
