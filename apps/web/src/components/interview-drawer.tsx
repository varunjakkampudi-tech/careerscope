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
import { localizedText, useInterfaceLocale } from '../lib/locale';
import styles from './interview-drawer.module.css';

const focusableSelector =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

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
  // The element that opened the drawer, captured when it opens so focus can
  // be restored to the exact trigger on close.
  const triggerRef = useRef<HTMLElement | null>(null);
  // Latest close callback without re-running the open effect (which would
  // recapture the trigger and reset focus) when the parent re-renders.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    triggerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Document-level handlers: Escape and the Tab trap must hold even if
    // focus somehow leaves the drawer, and a backdrop press closes only
    // when it lands on the backdrop itself, never on drawer content.
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !drawerRef.current) return;
      const focusable = [
        ...drawerRef.current.querySelectorAll<HTMLElement>(focusableSelector),
      ].filter((element) => element.getClientRects().length > 0);
      if (!focusable.length) {
        event.preventDefault();
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (!drawerRef.current.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    }
    function onMouseDown(event: MouseEvent): void {
      if (event.target === backdropRef.current) onCloseRef.current();
    }
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
      document.body.style.overflow = previousOverflow;
      triggerRef.current?.focus();
      triggerRef.current = null;
    };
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
