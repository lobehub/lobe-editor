import { registerHistory, createEmptyHistoryState } from '@lexical/history';
import { createEditor, REDO_COMMAND, UNDO_COMMAND } from 'lexical';
import { describe, expect, it, vi } from 'vitest';

import { forwardHistoryKeyToEditor } from '../react/historyKeys';

const key = (init: KeyboardEventInit) =>
  new KeyboardEvent('keydown', { cancelable: true, ...init });

const setup = () => {
  const editor = createEditor({
    namespace: 'test',
    onError: (error) => {
      throw error;
    },
  });
  const cleanup = registerHistory(editor, createEmptyHistoryState(), 300);
  const dispatched: string[] = [];
  const spy = vi.spyOn(editor, 'dispatchCommand').mockImplementation((command) => {
    dispatched.push(
      command === UNDO_COMMAND ? 'undo' : command === REDO_COMMAND ? 'redo' : 'other',
    );
    return true;
  });
  return { cleanup, dispatched, editor, spy };
};

const instance = (undo: number, redo: number) => ({
  historyRedoDepth: () => redo,
  historyUndoDepth: () => undo,
});

describe('forwardHistoryKeyToEditor', () => {
  it('undoes in the document when the code block has nothing to undo (Cmd+Z after a paste)', () => {
    const { dispatched, editor } = setup();
    const event = key({ key: 'z', metaKey: true });

    expect(forwardHistoryKeyToEditor(event, instance(0, 0), editor)).toBe(true);
    expect(dispatched).toEqual(['undo']);
    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves undo to CodeMirror while it has its own history', () => {
    const { dispatched, editor } = setup();
    const event = key({ ctrlKey: true, key: 'z' });

    expect(forwardHistoryKeyToEditor(event, instance(2, 0), editor)).toBe(false);
    expect(dispatched).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
  });

  it('redoes in the document on Cmd+Shift+Z and Ctrl+Y when CodeMirror has nothing to redo', () => {
    const { dispatched, editor } = setup();

    expect(
      forwardHistoryKeyToEditor(
        key({ key: 'Z', metaKey: true, shiftKey: true }),
        instance(0, 0),
        editor,
      ),
    ).toBe(true);
    expect(
      forwardHistoryKeyToEditor(key({ ctrlKey: true, key: 'y' }), instance(0, 0), editor),
    ).toBe(true);
    expect(
      forwardHistoryKeyToEditor(
        key({ key: 'Z', metaKey: true, shiftKey: true }),
        instance(0, 1),
        editor,
      ),
    ).toBe(false);
    expect(dispatched).toEqual(['redo', 'redo']);
  });

  it('ignores other keys and plain z', () => {
    const { dispatched, editor } = setup();

    expect(forwardHistoryKeyToEditor(key({ key: 'z' }), instance(0, 0), editor)).toBe(false);
    expect(
      forwardHistoryKeyToEditor(key({ key: 'Enter', metaKey: true }), instance(0, 0), editor),
    ).toBe(false);
    expect(
      forwardHistoryKeyToEditor(
        key({ altKey: true, key: 'z', metaKey: true }),
        instance(0, 0),
        editor,
      ),
    ).toBe(false);
    expect(dispatched).toEqual([]);
  });
});
