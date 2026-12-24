import type { LexicalEditor } from 'lexical';

import type { DocumentPoint, RenderedRange } from './points';

/**
 * Addresses a document's top-level blocks by id (`$.properties.nodeId`, else the node key),
 * whichever surface renders the document: the editor's own root, or virtualized islands that only
 * mount the blocks near the viewport.
 */
export interface BlockLocator {
  /** The editor whose DOM holds the block (an island under virtualization, else the document editor); null when not mounted. */
  editorOf: (blockId: string) => LexicalEditor | null;
  /**
   * Puts the caret in the block at a client point, at the character nearest it (a press in a blank
   * area beside the blocks: islands only cover their blocks). False when no block is there or the
   * surface is read-only. Only on a virtualized surface; a standard one has its root for that.
   */
  focusAt?: (clientX: number, clientY: number) => boolean;
  /** The mounted top-level block element, or null when not mounted or unknown. */
  element: (blockId: string) => HTMLElement | null;
  /** Top of the block in client (viewport) coordinates, like `getBoundingClientRect().top`: measured when mounted, estimated otherwise; null for an unknown id. */
  clientTop: (blockId: string) => number | null;
  /** Top of the block in px from the top of the content element: measured when laid out, estimated otherwise; null for an unknown id. */
  offset: (blockId: string) => number | null;
  /** Scroll so the block is visible ('start' default, or 'center'); resolves with its element once mounted and measured, null for an unknown id. */
  reveal: (
    blockId: string,
    options?: { behavior?: ScrollBehavior; block?: 'start' | 'center' },
  ) => Promise<HTMLElement | null>;
  /** The element blocks are laid out in: overlays (remote carets, comment marks) position against it. */
  readonly container: HTMLElement | null;
  /**
   * A DOM range from `anchor` to `focus` (points of the document editor's state, as a selection
   * or a collaboration cursor gives them), in the editor that renders them. Null when a block is
   * not mounted, or the points are in blocks two different islands render.
   */
  domRange: (anchor: DocumentPoint, focus?: DocumentPoint) => RenderedRange | null;
  /** The block's text in the document editor (`getTextContent()`), mounted or not; null for an unknown id. */
  text: (blockId: string) => string | null;
  /** A document point as a character offset in its top-level block's text, e.g. for a comment anchor. */
  textOffset: (point: DocumentPoint) => { blockId: string; offset: number } | null;
  /** A DOM range over characters [start, end) of a block's text; null when the block is not mounted. */
  textRange: (blockId: string, start: number, end: number) => RenderedRange | null;
  /** Called after the mounted set, block heights or block order change. Returns unsubscribe. */
  subscribe: (listener: () => void) => () => void;
  /** True when a virtualized surface renders the document. */
  readonly virtual: boolean;
  /** True while the whole document is selected (Cmd+A past a block on a virtualized surface). */
  readonly documentSelected?: boolean;
}

const locators = new WeakMap<LexicalEditor, BlockLocator>();
const watchers = new WeakMap<LexicalEditor, Set<() => void>>();

/** Install the locator of the surface rendering `editor`; the returned function removes it. */
export function registerBlockLocator(editor: LexicalEditor, locator: BlockLocator) {
  const changed = () => watchers.get(editor)?.forEach((listener) => listener());
  locators.set(editor, locator);
  changed();
  return () => {
    if (locators.get(editor) !== locator) return;
    locators.delete(editor);
    changed();
  };
}

/** The locator of the surface rendering the document editor `editor`, or null. */
export function getBlockLocator(editor: LexicalEditor | null | undefined): BlockLocator | null {
  return (editor && locators.get(editor)) || null;
}

/** Calls `listener` whenever the locator installed for `editor` is set or removed. Returns unsubscribe. */
export function watchBlockLocator(editor: LexicalEditor, listener: () => void) {
  let set = watchers.get(editor);
  if (!set) {
    set = new Set();
    watchers.set(editor, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}
