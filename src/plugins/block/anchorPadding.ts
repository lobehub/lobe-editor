export const ANCHOR_PADDING_CSS_VAR = '--lobe-block-anchor-padding';

/**
 * Default inline padding (px) reserved on the editor root so the floating
 * block menu / drag handle has room to render. Exported for consumers that
 * need to align surrounding chrome (e.g. a title section above the editor)
 * with the editor's content edge.
 */
export const DEFAULT_BLOCK_ANCHOR_PADDING = 54;

/** The CSS value of an `anchorPadding` option, or `null` when unset (the default applies). */
export const toAnchorPaddingValue = (anchorPadding?: number | string): string | null => {
  if (anchorPadding === undefined) return null;
  return typeof anchorPadding === 'number' ? `${anchorPadding}px` : anchorPadding;
};
