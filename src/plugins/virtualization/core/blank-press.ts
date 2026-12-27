import type { EditorRecycler } from './recycler';

/** Elements a press on is theirs: controls, and the islands' own editable roots. */
const OWN_PRESS =
  '[data-virtual-editor-content], button, a, input, textarea, select, label, [role="button"], [role="menuitem"], [contenteditable]';

interface CaretPosition {
  node: Node;
  offset: number;
}

/** The caret position the browser puts at a client point, or null (jsdom, older engines). */
function caretAt(doc: Document, x: number, y: number): CaretPosition | null {
  const position = (
    doc as Document & {
      caretPositionFromPoint?: (
        x: number,
        y: number,
      ) => { offset: number; offsetNode: Node } | null;
    }
  ).caretPositionFromPoint?.(x, y);
  if (position) return { node: position.offsetNode, offset: position.offset };
  const range = (
    doc as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }
  ).caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : null;
}

/**
 * Puts the caret in the row at `clientY`, at the character nearest `clientX` on that line, the way
 * a press in the padding of a standard editor does. Islands only cover their blocks: a press in the
 * gutter beside them (where the handles are) or in the host's blank area would otherwise land on
 * no editable element and leave the focus on the body. False when no row is at that height.
 */
export function focusAtPoint(host: EditorRecycler, clientX: number, clientY: number): boolean {
  const canvas = host.canvas.getBoundingClientRect();
  const last = host.rows.length - 1;
  const bottom = canvas.top + host.blockOffset(last) + (host.heights.values[last] ?? 0);
  if (last < 0 || clientY < canvas.top || clientY > bottom) return false;
  // The mounted row under the point, else the one the height index places there.
  let index = host.rowAt(clientY);
  for (const slot of host.pool.slots) {
    const rect = slot.active ? slot.element?.getBoundingClientRect() : undefined;
    if (rect && rect.height > 0 && clientY >= rect.top && clientY < rect.bottom) index = slot.index;
  }
  const id = host.rows[index]?.id;
  const slot = host.pool.slots.find(
    (item) => item.active && host.islands.get(item.id)?.ids.includes(id),
  );
  const root = slot && host.islands.get(slot.id)?.kernel.getRootElement();
  if (root) {
    const rect = root.getBoundingClientRect();
    const x = Math.min(Math.max(clientX, rect.left + 1), Math.max(rect.left + 1, rect.right - 1));
    const caret = caretAt(root.ownerDocument, x, clientY);
    if (caret && root.contains(caret.node)) {
      root.focus({ preventScroll: true });
      root.ownerDocument.getSelection()?.collapse(caret.node, caret.offset);
      return true;
    }
    // No character there (a decorator block, or no caret API): the start or end of the row.
    host.editing.focusBlock(index, clientX > rect.left + rect.width / 2, false);
    return true;
  }
  host.editing.focusBlock(index, clientX > canvas.left + canvas.width / 2, true);
  return true;
}

/**
 * On an editable surface, a press in the scroll pane's blank area or the gutter beside the rows
 * (not on an island, not on a control) puts the caret in the row at that height.
 */
export function registerBlankPress(host: EditorRecycler): () => void {
  const target: HTMLElement | Document =
    host.viewport instanceof HTMLElement ? host.viewport : host.canvas.ownerDocument;
  const onMouseDown = (event: Event) => {
    const press = event as MouseEvent;
    if (!host.options.editable || press.defaultPrevented || press.button !== 0) return;
    if (press.shiftKey || press.metaKey || press.ctrlKey || press.altKey) return;
    const element = press.target;
    if (!(element instanceof Element)) return;
    const blank =
      element.contains(host.canvas) ||
      (host.canvas.contains(element) && !element.closest(OWN_PRESS));
    if (!blank || !focusAtPoint(host, press.clientX, press.clientY)) return;
    // Keep the browser from moving the focus to the body (or starting a selection) from here.
    press.preventDefault();
  };
  target.addEventListener('mousedown', onMouseDown);
  return () => target.removeEventListener('mousedown', onMouseDown);
}
