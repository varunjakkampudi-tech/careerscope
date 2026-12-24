'use client';

import { useId, useState } from 'react';
import { localizedText, useInterfaceLocale } from '../lib/locale';
import { previewPageScrollTop } from '../lib/resume-text-preview';
import styles from './resume-panel.module.css';

/**
 * In-app preview for a DOCX resume (Stage 4.06). This is the extracted text
 * only, labelled as such: DOCX layout, fonts, tables and images are not
 * rendered, and nothing here pretends otherwise. The original file stays
 * available through the download link beside it.
 *
 * The text sits in a read-only textarea so it is reachable and scrollable by
 * keyboard (including PageUp/PageDown) and readable by assistive technology
 * as plain text, matching the extracted-text view used for PDFs.
 */
export default function ResumeDocxPreview({ text }: { text: string }) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [expanded, setExpanded] = useState(false);
  const regionId = useId();
  return (
    <div>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={regionId}
        onClick={() => setExpanded((current) => !current)}
      >
        {expanded ? t('resumeDocxPreviewClose') : t('resumeDocxPreviewOpen')}
      </button>
      {expanded && (
        <div id={regionId} role="region" aria-label={t('resumeDocxPreviewRegionLabel')}>
          <p>{t('resumeDocxPreviewNote')}</p>
          <textarea
            className={styles.extractedText}
            aria-label={t('resumeDocxPreviewTextLabel')}
            value={text}
            rows={14}
            readOnly
            onKeyDown={(event) => {
              if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
              const field = event.currentTarget;
              const next = previewPageScrollTop(
                event.key,
                field.scrollTop,
                field.clientHeight,
                field.scrollHeight,
              );
              if (next === null) return;
              event.preventDefault();
              field.scrollTop = next;
            }}
          />
        </div>
      )}
    </div>
  );
}
