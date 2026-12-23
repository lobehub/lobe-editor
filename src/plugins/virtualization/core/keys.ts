import { mergeRegister } from '@lexical/utils';
import {
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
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
        if (!$atEdge(false) || slot.index === 0) return false;
        event?.preventDefault();
        editing.focusBlock(slot.index - 1, true);
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      KEY_ARROW_DOWN_COMMAND,
      (event) => {
        if (event?.shiftKey) return editing.merge.extendForKey(slot, 'down');
        if (!$atEdge(true)) return false;
        const index = slot.index + island.ids.length;
        if (index >= host.rows.length) return false;
        event?.preventDefault();
        editing.focusBlock(index);
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      KEY_ARROW_LEFT_COMMAND,
      (event) => !!event?.shiftKey && editing.merge.extendForKey(slot, 'left'),
      COMMAND_PRIORITY_CRITICAL,
    ),
    editor.registerCommand(
      KEY_ARROW_RIGHT_COMMAND,
      (event) => !!event?.shiftKey && editing.merge.extendForKey(slot, 'right'),
      COMMAND_PRIORITY_CRITICAL,
    ),
  );
}
