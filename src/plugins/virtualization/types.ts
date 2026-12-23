import type { RefObject } from 'react';

import type { SerializedBlock } from './utils/serialize';

export interface EditorVirtualizationOptions {
  /** Islands accept edits and write them back to the document editor. Defaults to false (read-only). */
  editable?: boolean;
  /** A first guess at a block's height (px) before it is measured; defaults to an estimate from its JSON. */
  estimateBlockHeight?: (block: SerializedBlock, width: number) => number;
  /** Extra rendered pixels before and after the viewport. Defaults to 1.5 viewport heights. */
  overscan?: number;
  /** Islands kept mounted after they scroll out of view. Zero rebinds every return. Defaults to 32. */
  preserveCapacity?: number;
  /**
   * Rows kept mounted from one end of a text selection to the other while the reader scrolls
   * away, so a selection (and a copy of it) stays whole. Past it only the two ends stay. Default 200.
   */
  selectionPinLimit?: number;
  /** Rows one island may span while a selection or a join extends it across blocks. Default 200. */
  selectionMergeLimit?: number;
  /** The scrolling viewport, not its content. Defaults to the nearest scrollable ancestor. */
  scrollContainer?: HTMLElement | RefObject<HTMLElement | null> | (() => HTMLElement | null);
}
