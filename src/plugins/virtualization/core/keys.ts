import { mergeRegister } from '@lexical/utils';
import {
  $createNodeSelection,
  $createRangeSelection,
  $createRangeSelectionFromDom,
  $getRoot,
  $getSelection,
  $isDecoratorNode,
  $isElementNode,
  $isNodeSelection,
  $isRangeSelection,
  $isRootNode,
  $setSelection,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_HIGH,
  type CommandListener,
  DELETE_CHARACTER_COMMAND,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_LEFT_COMMAND,
  KEY_ARROW_RIGHT_COMMAND,
  KEY_ARROW_UP_COMMAND,
  type LexicalCommand,
  type LexicalEditor,
  REDO_COMMAND,
  UNDO_COMMAND,
} from 'lexical';

import type { IEditorKernel } from '@/types';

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
 * Whether an arrow key in direction `end` leaves the island: a selected block decorator (an
 * image) is one unit; a caret on the island's root (beside a block decorator) is at the edge when
 * it is before the first or after the last block; otherwise the caret is on the first/last visual
 * line (`line`, when measurable) or at the first/last position.
 */
function $arrowLeaves(end: boolean, line: boolean | null) {
  const selection = $getSelection();
  if ($isNodeSelection(selection))
    return selection.getNodes().some((node) => $isRootNode(node.getParent()));
  if ($isRangeSelection(selection) && selection.isCollapsed() && selection.anchor.key === 'root')
    return selection.anchor.offset === (end ? $getRoot().getChildrenSize() : 0);
  return line ?? $atEdge(end);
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

/** The DOM caret's rect when the island holds it and it measures. */
function caretRect(editor: LexicalEditor) {
  const root = editor.getRootElement();
  const selection = root?.ownerDocument.getSelection();
  if (!root || !selection?.rangeCount || !root.contains(selection.anchorNode)) return null;
  const rect = selection.getRangeAt(0).getBoundingClientRect();
  return rect.height ? rect : null;
}

/**
 * The caret is not on the island's first/last line by its geometry, so the key is left to the
 * browser. Where the browser finds no line to go to (the text below an inline image, a line the
 * layout does not stack) it leaves the caret on its line; then `leave` moves to the next block.
 */
function leaveIfStuck(editor: LexicalEditor, leave: () => void) {
  const before = caretRect(editor);
  if (!before) return;
  requestAnimationFrame(() => {
    const after = caretRect(editor);
    const collapsed = editor.getEditorState().read(() => {
      const selection = $getSelection();
      return $isRangeSelection(selection) && selection.isCollapsed();
    });
    if (after && collapsed && Math.abs(after.top - before.top) < before.height / 2) leave();
  });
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
  // A block decorator (an image) is selected whole, as the standard editor does.
  const decorator = editor
    .getEditorState()
    .read(() => $isDecoratorNode($getRoot().getChildAtIndex(position)));
  if (decorator)
    return editor.update(() => {
      const block = $getRoot().getChildAtIndex(position);
      if (!block) return;
      const selection = $createNodeSelection();
      selection.add(block.getKey());
      $setSelection(selection);
    });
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
  // Ahead of the island's own high commands (CommonPlugin's), which keep the caret inside a
  // standalone editor at its first or last block; after an open menu's (the slash menu's,
  // relayed from the document editor at CRITICAL), which navigates its items.
  const high = (command: LexicalCommand<KeyboardEvent>, listener: CommandListener<KeyboardEvent>) =>
    (island.kernel as IEditorKernel).registerHighCommand(command, listener, COMMAND_PRIORITY_HIGH);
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
    high(KEY_ARROW_UP_COMMAND, (event) => {
      if (event?.shiftKey) return editing.merge.extendForKey(slot, 'up');
      // On the first line the browser cannot move up out of the island's root.
      if (slot.index === 0) return false;
      const upColumn = caretColumn(editor);
      if (!$arrowLeaves(false, onEdgeLine(editor, false))) {
        leaveIfStuck(editor, () =>
          editing.focusBlock(slot.index - 1, true, true, undefined, upColumn),
        );
        return false;
      }
      event?.preventDefault();
      // The caret leaves: a selection kept here would take the DOM focus back on commit.
      $setSelection(null);
      editing.focusBlock(slot.index - 1, true, true, undefined, upColumn);
      return true;
    }),
    high(KEY_ARROW_DOWN_COMMAND, (event) => {
      if (event?.shiftKey) return editing.merge.extendForKey(slot, 'down');
      const index = slot.index + island.ids.length;
      if (index >= host.rows.length) return false;
      const downColumn = caretColumn(editor);
      if (!$arrowLeaves(true, onEdgeLine(editor, true))) {
        leaveIfStuck(editor, () => editing.focusBlock(index, false, true, undefined, downColumn));
        return false;
      }
      event?.preventDefault();
      $setSelection(null);
      editing.focusBlock(index, false, true, undefined, downColumn);
      return true;
    }),
    high(KEY_ARROW_LEFT_COMMAND, (event) => {
      if (event?.shiftKey) return editing.merge.extendForKey(slot, 'left');
      if (slot.index === 0 || !$arrowLeaves(false, null)) return false;
      event?.preventDefault();
      $setSelection(null);
      editing.focusBlock(slot.index - 1, true);
      return true;
    }),
    high(KEY_ARROW_RIGHT_COMMAND, (event) => {
      if (event?.shiftKey) return editing.merge.extendForKey(slot, 'right');
      const index = slot.index + island.ids.length;
      if (index >= host.rows.length || !$arrowLeaves(true, null)) return false;
      event?.preventDefault();
      $setSelection(null);
      editing.focusBlock(index);
      return true;
    }),
  );
}
