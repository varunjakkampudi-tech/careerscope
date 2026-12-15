'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { readResumePreviewPdf } from '../lib/resume-preview-bytes';

type State = 'closed' | 'loading' | 'ready' | 'failed';
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_EDGE = 1600;

export default function ResumePdfPreview({ filePath }: { filePath: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const controller = useRef<AbortController>(null);
  const [state, setState] = useState<State>('closed');

  const clear = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    if (canvas.current) canvas.current.width = canvas.current.height = 0;
  }, []);
  useEffect(() => clear, [clear]);

  async function open() {
    clear();
    const request = new AbortController();
    controller.current = request;
    setState('loading');
    let dispose: (() => Promise<void>) | undefined;
    const timeout = window.setTimeout(() => {
      if (controller.current === request) {
        clear();
        setState('failed');
      }
    }, 15_000);
    try {
      const response = await fetch(filePath, {
        credentials: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        signal: request.signal,
      });
      const data = await readResumePreviewPdf(response, request.signal, MAX_BYTES);
      const pdf = await import('pdfjs-dist');
      request.signal.throwIfAborted();
      pdf.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.min.mjs',
        import.meta.url,
      ).toString();
      const task = pdf.getDocument({
        data,
        isEvalSupported: false,
        enableXfa: false,
        useSystemFonts: false,
        useWasm: false,
        stopAtErrors: true,
        maxImageSize: 4_000_000,
        canvasMaxAreaInBytes: 12_000_000,
      });
      let destruction: Promise<void> | undefined;
      const destroy = () => (destruction ??= task.destroy());
      const cancel = () => void destroy().catch(() => {});
      dispose = () => {
        request.signal.removeEventListener('abort', cancel);
        return destroy();
      };
      request.signal.addEventListener('abort', cancel, { once: true });

      const page = await (await task.promise).getPage(1);
      request.signal.throwIfAborted();
      const surface = canvas.current;
      if (!surface) return;
      const base = page.getViewport({ scale: 1 });
      const largest = Math.max(base.width, base.height);
      if (!Number.isFinite(largest) || base.width <= 0 || base.height <= 0 || largest > 50_000)
        throw new Error('Unsupported page dimensions.');
      const viewport = page.getViewport({ scale: Math.min(1, MAX_EDGE / largest) });
      surface.width = Math.max(1, Math.ceil(viewport.width));
      surface.height = Math.max(1, Math.ceil(viewport.height));
      const render = page.render({ canvas: surface, viewport });
      const cancelRender = () => render.cancel();
      request.signal.addEventListener('abort', cancelRender, { once: true });
      try {
        await render.promise;
        if (controller.current === request) setState('ready');
      } finally {
        request.signal.removeEventListener('abort', cancelRender);
      }
    } catch {
      if (controller.current === request) {
        clear();
        setState('failed');
      }
    } finally {
      window.clearTimeout(timeout);
      await dispose?.().catch(() => {});
    }
  }

  const expanded = state !== 'closed';
  return (
    <div>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => {
          if (expanded) {
            clear();
            setState('closed');
          } else void open();
        }}
      >
        {expanded ? 'Close PDF preview' : 'Preview first PDF page'}
      </button>
      {expanded && (
        <p role="status">
          {state === 'loading'
            ? 'Loading PDF preview…'
            : state === 'failed'
              ? 'PDF preview unavailable. Use the extracted text or download the original.'
              : 'First PDF page ready. Use the extracted text below for an accessible version.'}
        </p>
      )}
      <canvas
        ref={canvas}
        hidden={state !== 'ready'}
        aria-hidden="true"
        style={{ maxWidth: '100%', height: 'auto' }}
      />
    </div>
  );
}
