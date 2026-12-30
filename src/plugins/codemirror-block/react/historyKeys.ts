import type { LexicalEditor } from 'lexical';
import { REDO_COMMAND, UNDO_COMMAND } from 'lexical';

interface CodeMirrorHistory {
  historyRedoDepth(): number;
  historyUndoDepth(): number;
}

const getHistoryAction = (event: KeyboardEvent): 'undo' | 'redo' | null => {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey) return 'redo';
  return null;
};

/**
 * Undo / redo pressed inside a code block that has nothing of its own to undo or redo goes to
 * the document history instead, so Cmd+Z right after a paste or an insert removes the block.
 * @returns true when the key was handled by the document editor
 */
export const forwardHistoryKeyToEditor = (
  event: KeyboardEvent,
  instance: CodeMirrorHistory,
  editor: LexicalEditor,
): boolean => {
  const action = getHistoryAction(event);
  if (!action) return false;

  const depth = action === 'undo' ? instance.historyUndoDepth() : instance.historyRedoDepth();
  if (depth > 0) return false;

  const handled = editor.dispatchCommand(
    action === 'undo' ? UNDO_COMMAND : REDO_COMMAND,
    undefined,
  );
  if (handled) event.preventDefault();
  return handled;
};
