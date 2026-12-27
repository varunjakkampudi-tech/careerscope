'use client';

/**
 * Contextual interview drawer (17.10): hosts the existing interview
 * organizer for the selected lead in an accessible modal drawer, opened
 * from the lead detail instead of taking permanent space in the flow.
 * Focus is trapped while open, Escape and backdrop click close it, and
 * focus returns to the trigger. The organizer itself is unchanged.
 */

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useFocusTrap } from '../lib/focus-trap';
import { localizedText, useInterfaceLocale } from '../lib/locale';
import styles from './interview-drawer.module.css';

export default function InterviewDrawer({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const locale = useInterfaceLocale();
  const titleId = useId();
  const drawerRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // Latest close callback without re-running the open effect (which would
  // recapture the trigger and reset focus) when the parent re-renders.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useFocusTrap(open, drawerRef, {
    onEscape: () => onCloseRef.current(),
    initialFocusRef: closeRef,
  });

  useEffect(() => {
    if (!open) return;
    // A backdrop press closes only when it lands on the backdrop itself,
    // never on drawer content.
    function onMouseDown(event: MouseEvent): void {
      if (event.target === backdropRef.current) onCloseRef.current();
    }
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [open]);

  if (!open) return null;

  return (
    <div ref={backdropRef} className={styles.backdrop}>
      <div
        ref={drawerRef}
        className={styles.drawer}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className={styles.header}>
          <div>
            <h2 id={titleId} className={styles.title}>
              {localizedText(locale, 'interviewDrawerTitle')}
            </h2>
            <p className={styles.intro}>{localizedText(locale, 'interviewDrawerIntro')}</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className={styles.closeButton}
            aria-label={localizedText(locale, 'interviewDrawerClose')}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className={styles.body}>{children}</div>
      </div>
    </div>
  );
}
