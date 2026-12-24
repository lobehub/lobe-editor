import {
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_LOW,
  KEY_ENTER_COMMAND,
  KEY_ESCAPE_COMMAND,
  KEY_TAB_COMMAND,
} from 'lexical';
import { describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import type { IEditorKernel } from '@/types';

const kernel = () => {
  const editor = Editor.createEditor() as IEditorKernel;
  editor.initNodeEditor();
  return editor;
};

describe('Kernel.relayHighCommands', () => {
  it("runs the source kernel's high commands on the target editor, by priority", () => {
    const source = kernel();
    const target = kernel();
    const calls: string[] = [];
    target.registerHighCommand(
      KEY_ENTER_COMMAND,
      () => {
        calls.push('target-low');
        return true;
      },
      COMMAND_PRIORITY_LOW,
    );
    source.registerHighCommand(
      KEY_ENTER_COMMAND,
      () => {
        calls.push('source-critical');
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
    const release = target.relayHighCommands!(source);
    target.getLexicalEditor()!.dispatchCommand(KEY_ENTER_COMMAND, null);
    // A source listener at a higher priority runs before the target's own lower one.
    expect(calls).toEqual(['source-critical', 'target-low']);
    release();
    calls.length = 0;
    target.getLexicalEditor()!.dispatchCommand(KEY_ENTER_COMMAND, null);
    expect(calls).toEqual(['target-low']);
  });

  it('relays commands the source registers later, and stops when they are removed', () => {
    const source = kernel();
    const target = kernel();
    target.relayHighCommands!(source);
    const listener = vi.fn(() => true);
    const unregister = source.registerHighCommand(
      KEY_TAB_COMMAND,
      listener,
      COMMAND_PRIORITY_CRITICAL,
    );
    const event = new KeyboardEvent('keydown', { key: 'Tab' });
    expect(target.getLexicalEditor()!.dispatchCommand(KEY_TAB_COMMAND, event)).toBe(true);
    expect(listener).toHaveBeenCalledWith(event, target.getLexicalEditor());
    unregister();
    expect(target.getLexicalEditor()!.dispatchCommand(KEY_TAB_COMMAND, event)).toBe(false);
    // Registering again (a React plugin re-registers on every render) relays again.
    source.registerHighCommand(KEY_TAB_COMMAND, listener, COMMAND_PRIORITY_CRITICAL);
    expect(target.getLexicalEditor()!.dispatchCommand(KEY_TAB_COMMAND, event)).toBe(true);
  });

  it("keeps relaying a command after the target's own listeners for it are removed", () => {
    const source = kernel();
    const target = kernel();
    target.relayHighCommands!(source);
    const relayed = vi.fn(() => true);
    source.registerHighCommand(KEY_ESCAPE_COMMAND, relayed, COMMAND_PRIORITY_CRITICAL);
    const own = target.registerHighCommand(KEY_ESCAPE_COMMAND, () => false, COMMAND_PRIORITY_LOW);
    own();
    target.getLexicalEditor()!.dispatchCommand(KEY_ESCAPE_COMMAND, new KeyboardEvent('keydown'));
    expect(relayed).toHaveBeenCalledTimes(1);
  });
});
