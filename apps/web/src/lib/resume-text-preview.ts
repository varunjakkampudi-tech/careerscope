/**
 * Keyboard paging for read-only extracted-text previews. Native PageUp and
 * PageDown in a textarea scroll the document instead of the field on some
 * platforms, so the preview handles them explicitly and clamps to the
 * field's own scroll range.
 */
export function previewPageScrollTop(
  key: string,
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
): number | null {
  if (key !== 'PageDown' && key !== 'PageUp') return null;
  if (scrollHeight <= clientHeight) return null;
  const page = clientHeight * 0.9;
  const next = scrollTop + (key === 'PageDown' ? page : -page);
  return Math.min(Math.max(next, 0), scrollHeight - clientHeight);
}
