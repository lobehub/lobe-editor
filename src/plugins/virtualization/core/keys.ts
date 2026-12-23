import { mergeRegister } from '@lexical/utils';
import {
  $createRangeSelection,
  $createRangeSelectionFromDom,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $setSelection,
  COMMAND_PRIORITY_CRITICAL,
  DELETE_CHARACTER_COMMAND,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_LEFT_COMMAND,
  KEY_ARROW_RIGHT_COMMAND,
  KEY_ARROW_UP_COMMAND,
  type LexicalEditor,
  REDO_COMMAND,
  UNDO_COMMAND,
} from 'lexical';

import type { IslandEditing } from './editing';
import type { Island } from './island';
import type { Slot } from './layout';
import { $textOffsetIn, $textPointAt } from './points';
import type { EditorRecycler } from './recycler';

/** A collapsed caret at the very start (or end) of the island's content. */
export function $atEdge(end: boolean) {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  const node = end ? $getRoot().getLastDescendant() : $getRoot().getFirstDescendant();
  if (!node) return false;
  const { anchor } = selection;
  if (anchor.key === node.getKey()) return anchor.offset === (end ? node.getTextContentSize() : 0);
  // An empty block: the caret sits on the element itself.
  return $isElementNode(node) && anchor.key === node.getKey();
}

/**
 * Whether the DOM caret sits on the first (or last) visual line of the island's content: within
 * a line height of the first (last) block's top (bottom). Null when there is no measurable caret.
 */
function onEdgeLine(editor: LexicalEditor, last: boolean): boolean | null {
  const root = editor.getRootElement();
  const selection = root?.ownerDocument.getSelection();
  if (!root || !selection?.rangeCount || !root.contains(selection.anchorNode)) return null;
  const caret = selection.getRangeAt(0).getBoundingClientRect();
  const edge = (last ? root.lastElementChild : root.firstElementChild)?.getBoundingClientRect();
  if (!caret.height || !edge?.height) return null;
  return last ? edge.bottom - caret.bottom < caret.height : caret.top - edge.top < caret.height;
}

/** Where the caret is, to keep its column in the next block: x, and its offset in the block text. */
export interface CaretColumn {
  offset: number;
  x: number | null;
}

function caretColumn(editor: LexicalEditor): CaretColumn {
  const selection = editor.getRootElement()?.ownerDocument.getSelection();
  const rect = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null;
  const offset = editor.getEditorState().read(() => {
    const current = $getSelection();
    if (!$isRangeSelection(current)) return 0;
    const top = current.anchor.getNode().getTopLevelElement();
    const { key, offset, type } = current.anchor;
    return (top && $textOffsetIn(top, key, offset, type)) ?? 0;
  });
  return { offset, x: rect && rect.width + rect.height > 0 ? rect.left : null };
}

/**
 * Put the caret in top-level block `position` of `editor` at `column`: under the same x on its
 * first (or, with `last`, last) line where the browser can locate a point, else at the same
 * text offset.
 */
export function placeAtColumn(
  editor: LexicalEditor,
  position: number,
  column: CaretColumn,
  last: boolean,
) {
  const root = editor.getRootElement();
  const element = root?.children[position] as HTMLElement | undefined;
  const document = root?.ownerDocument;
  if (element && document && column.x !== null) {
    const rect = element.getBoundingClientRect();
    const y = last ? rect.bottom - 2 : rect.top + 2;
    let range: Range | null = null;
    const point = document.caretPositionFromPoint?.(column.x, y);
    if (point) {
      range = document.createRange();
      range.setStart(point.offsetNode, point.offset);
    } else range = document.caretRangeFromPoint?.(column.x, y) ?? null;
    if (range && element.contains(range.startContainer)) {
      range.collapse(true);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      editor.update(() => {
        const next = selection && $createRangeSelectionFromDom(selection, editor);
        if (next) $setSelection(next);
      });
      return;
    }
  }
  editor.update(() => {
    const block = $getRoot().getChildAtIndex(position);
    if (!block) return;
    const point = $textPointAt(block, column.offset);
    if (!point) return void (last ? block.selectEnd() : block.selectStart());
    const selection = $createRangeSelection();
    selection.anchor.set(point.key, point.offset, 'text');
    selection.focus.set(point.key, point.offset, 'text');
    $setSelection(selection);
  });
}

/**
 * The keys an island hands to the document: undo and redo (the document editor's history), a
 * character deletion across the island's edge (a join with the neighbouring row), and caret moves
 * and selection extension across rows.
 */
export function registerIslandKeys(
  host: EditorRecycler,
  editing: IslandEditing,
  slot: Slot,
  island: Island,
  editor: LexicalEditor,
): () => void {
  const master = host.master;
  return mergeRegister(
    editor.registerCommand(
      UNDO_COMMAND,
      () => {
        if (!editing.editable) return false;
        master.dispatchCommand(UNDO_COMMAND, undefined);
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      REDO_COMMAND,
      () => {
        if (!editing.editable) return false;
        master.dispatchCommand(REDO_COMMAND, undefined);
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    // Rich text dispatches a character deletion once the block-level Backspace/Delete handlers
    // (heading to paragraph, quote unwrap, outdent) have passed: joining here, at the island edge,
    // is where the standard editor would merge the blocks.
    editor.registerCommand(
      DELETE_CHARACTER_COMMAND,
      (backward) =>
        editing.editable && $atEdge(!backward) && editing.merge.joinNeighbor(slot, backward),
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      KEY_ARROW_UP_COMMAND,
      (event) => {
        if (event?.shiftKey) return editing.merge.extendForKey(slot, 'up');
        // On the first line the browser cannot move up out of the island's root.
        if (slot.index === 0 || !(onEdgeLine(editor, false) ?? $atEdge(false))) return false;
        event?.preventDefault();
        editing.focusBlock(slot.index - 1, true, true, undefined, caretColumn(editor));
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      KEY_ARROW_DOWN_COMMAND,
      (event) => {
        if (event?.shiftKey) return editing.merge.extendForKey(slot, 'down');
        const index = slot.index + island.ids.length;
        if (index >= host.rows.length || !(onEdgeLine(editor, true) ?? $atEdge(true))) return false;
        event?.preventDefault();
        editing.focusBlock(index, false, true, undefined, caretColumn(editor));
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      KEY_ARROW_LEFT_COMMAND,
      (event) => {
        if (event?.shiftKey) return editing.merge.extendForKey(slot, 'left');
        if (slot.index === 0 || !$atEdge(false)) return false;
        event?.preventDefault();
        editing.focusBlock(slot.index - 1, true);
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      KEY_ARROW_RIGHT_COMMAND,
      (event) => {
        if (event?.shiftKey) return editing.merge.extendForKey(slot, 'right');
        const index = slot.index + island.ids.length;
        if (index >= host.rows.length || !$atEdge(true)) return false;
        event?.preventDefault();
        editing.focusBlock(index);
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
  );
}
