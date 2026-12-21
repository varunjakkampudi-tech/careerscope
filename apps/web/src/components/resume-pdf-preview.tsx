'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { localizedText, useInterfaceLocale } from '../lib/locale';
import { readResumePreviewPdf } from '../lib/resume-preview-bytes';
import { NoticeState } from './ui-states';

type PdfTask = ReturnType<(typeof import('pdfjs-dist'))['getDocument']>;
type State = 'closed' | 'loading' | 'ready' | 'failed';
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_EDGE = 1600;

export default function ResumePdfPreview({ filePath }: { filePath: string }) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const canvas = useRef<HTMLCanvasElement>(null);
  const controller = useRef<AbortController>(null);
  const documentTask = useRef<PdfTask | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [state, setState] = useState<State>('closed');

  const clear = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    const task = documentTask.current;
    documentTask.current = null;
    if (task) void task.destroy().catch(() => {});
    if (canvas.current) canvas.current.width = canvas.current.height = 0;
  }, []);
  useEffect(() => clear, [clear]);

  async function showPage(target: number) {
    if (controller.current) return;
    const request = new AbortController();
    controller.current = request;
    setState('loading');
    const timeout = window.setTimeout(() => {
      if (controller.current === request) {
        clear();
        setState('failed');
      }
    }, 15_000);
    try {
      let task = documentTask.current;
      if (!task) {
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
        task = pdf.getDocument({
          data,
          isEvalSupported: false,
          enableXfa: false,
          useSystemFonts: false,
          useWasm: false,
          stopAtErrors: true,
          maxImageSize: 4_000_000,
          canvasMaxAreaInBytes: 12_000_000,
        });
        documentTask.current = task;
      }
      const document = await task.promise;
      request.signal.throwIfAborted();
      const page = await document.getPage(target);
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
        if (controller.current === request) {
          setPageNumber(target);
          setPageCount(document.numPages);
          setState('ready');
        }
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
      if (controller.current === request) controller.current = null;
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
            setPageCount(0);
            setPageNumber(1);
            setState('closed');
          } else void showPage(1);
        }}
      >
        {expanded ? t('resumePdfPreviewClose') : t('resumePdfPreviewOpen')}
      </button>
      {expanded && (
        <NoticeState tone="status">
          {state === 'loading'
            ? t('resumePdfPreviewLoading')
            : state === 'failed'
              ? t('resumePdfPreviewUnavailable')
              : t('resumePdfPreviewPageReady')
                  .replace('{count}', String(pageCount))
                  .replace('{value}', String(pageNumber))}
        </NoticeState>
      )}
      {expanded && pageCount > 1 && (
        <div role="group" aria-label={t('resumePdfPreviewPagesLabel')}>
          <button
            type="button"
            aria-disabled={state !== 'ready' || pageNumber === 1}
            onClick={() => {
              if (state === 'ready' && pageNumber > 1) void showPage(pageNumber - 1);
            }}
          >
            {t('resumePdfPreviewPrevious')}
          </button>
          <button
            type="button"
            aria-disabled={state !== 'ready' || pageNumber === pageCount}
            onClick={() => {
              if (state === 'ready' && pageNumber < pageCount) void showPage(pageNumber + 1);
            }}
          >
            {t('resumePdfPreviewNext')}
          </button>
        </div>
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
