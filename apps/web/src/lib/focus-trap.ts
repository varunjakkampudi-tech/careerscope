'use client';

/**
 * Modal focus trap shared by every `aria-modal` dialog: focus moves into
 * the dialog on open, Tab and Shift+Tab cycle inside it (and pull focus
 * back if it somehow leaves), Escape closes when the dialog allows it,
 * body scroll locks while open, and focus returns to the trigger on
 * close. A blocking dialog simply omits `onEscape`.
 */

import { useEffect, useRef, type RefObject } from 'react';

export const focusableSelector =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Where Tab should land inside a trap of `count` focusable elements when
 * the active element is at `activeIndex` (-1 when focus is outside the
 * dialog or on a non-focusable part of it). Returns the index to focus,
 * -1 to swallow the keystroke when nothing is focusable, or null to let
 * the browser move focus normally within the dialog.
 */
export function trapFocusIndex(
  count: number,
  activeIndex: number,
  shiftKey: boolean,
): number | null {
  if (count === 0) return -1;
  if (activeIndex < 0) return 0;
  if (shiftKey && activeIndex === 0) return count - 1;
  if (!shiftKey && activeIndex === count - 1) return 0;
  return null;
}

export function useFocusTrap(
  open: boolean,
  containerRef: RefObject<HTMLElement | null>,
  options: {
    onEscape?: () => void;
    initialFocusRef?: RefObject<HTMLElement | null>;
  } = {},
): void {
  const { initialFocusRef } = options;
  // Latest Escape handler without re-running the open effect (which would
  // recapture the trigger and reset focus) when the parent re-renders.
  const onEscapeRef = useRef(options.onEscape);
  useEffect(() => {
    onEscapeRef.current = options.onEscape;
  }, [options.onEscape]);

  useEffect(() => {
    if (!open) return;
    const container = containerRef.current;
    if (!container) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusable = () =>
      [...container.querySelectorAll<HTMLElement>(focusableSelector)].filter(
        (element) => element.getClientRects().length > 0,
      );
    (initialFocusRef?.current ?? focusable()[0])?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Document-level handler: Escape and the Tab trap must hold even if
    // focus somehow leaves the dialog.
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        if (onEscapeRef.current) {
          event.preventDefault();
          onEscapeRef.current();
        }
        return;
      }
      if (event.key !== 'Tab') return;
      const elements = focusable();
      const target = trapFocusIndex(
        elements.length,
        elements.indexOf(document.activeElement as HTMLElement),
        event.shiftKey,
      );
      if (target === null) return;
      event.preventDefault();
      if (target >= 0) elements[target]?.focus();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      trigger?.focus();
    };
  }, [open, containerRef, initialFocusRef]);
}
