import { $getRoot, $setCompositionKey, CONTROLLED_TEXT_INSERTION_COMMAND } from 'lexical';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { Kernel } from '@/editor-kernel/kernel';
import { CommonPlugin } from '@/plugins/common';

let kernel: Kernel;
let root: HTMLDivElement;

beforeEach(() => {
  // Only fake setTimeout: Lexical reads performance.now() to decide whether to flush text mutations.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  kernel = new Kernel();
  kernel.registerPlugins([CommonPlugin]);
  root = document.createElement('div');
  root.contentEditable = 'true';
  document.body.append(root);
});

afterEach(() => {
  kernel.destroy();
  root.remove();
  vi.useRealTimers();
});

const flushMutations = () => new Promise<void>((resolve) => queueMicrotask(resolve));

/** Commits pending updates, fires Lexical's deferred composition cleanup, then commits again. */
const settle = async () => {
  await flushMutations();
  vi.runOnlyPendingTimers();
  await flushMutations();
};

/** Marks a paragraph holding `text` as the IME composition, then lets the IME clear it in the DOM. */
const composeThenClear = async (text: string) => {
  const editor = kernel.setRootElement(root);
  kernel.setDocument('text', text);
  editor.update(
    () => {
      const textNode = $getRoot().getAllTextNodes()[0];
      textNode.selectEnd();
      $setCompositionKey(textNode.getKey());
    },
    { discrete: true },
  );

  root.querySelector('[data-lexical-text]')!.firstChild!.nodeValue = '';
  await flushMutations();
  return editor;
};

// Cancelling a macOS IME composition first empties the composing text, then commits the raw
// input into the same place. Lexical used to remove that text node on a deferred timer even after
// it was filled again, losing the committed text (fixed upstream in Lexical 0.46.0, #8701).
it('keeps text committed after a cancelled composition empties the composing node', async () => {
  const editor = await composeThenClear('ceshi');

  editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, 'ceshi');
  await settle();

  editor.getEditorState().read(() => expect($getRoot().getTextContent()).toBe('ceshi'));
  expect(root.textContent).toBe('ceshi');
});

it('still removes the composing text node when it stays empty', async () => {
  const editor = await composeThenClear('ceshi');

  await settle();

  editor.getEditorState().read(() => {
    expect($getRoot().getTextContent()).toBe('');
    expect($getRoot().getAllTextNodes()).toHaveLength(0);
  });
});
