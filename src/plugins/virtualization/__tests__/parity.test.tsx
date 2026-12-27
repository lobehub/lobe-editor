import {
  $createRangeSelection,
  $getRoot,
  $isElementNode,
  $isTextNode,
  $setSelection,
  KEY_BACKSPACE_COMMAND,
  type LexicalEditor,
} from 'lexical';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { CommonPlugin } from '@/plugins/common/plugin';
import { MarkdownPlugin } from '@/plugins/markdown/plugin';
import type { IEditor } from '@/types';

import { getBlockLocator } from '../locator/registry';
import { ReactVirtualizedPlainText } from '../react';
import { installLayout, installResizeObservers } from './dom-harness';
import { documentJson, paragraphJson } from './fixtures';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let layout: ReturnType<typeof installLayout>;
let roots: Root[] = [];
const cleanups: Array<() => void> = [];
const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

/** Block shapes whose Backspace at the start the standard editor handles before joining. */
const blocks: Record<string, () => Record<string, unknown>> = {
  heading: () => ({ ...paragraphJson('b2', 'Second'), tag: 'h2', type: 'heading' }),
  indented: () => ({ ...paragraphJson('b2', 'Second'), indent: 1 }),
  paragraph: () => paragraphJson('b2', 'Second'),
  quote: () => ({ ...paragraphJson('b2', 'Second'), type: 'quote' }),
};

const docWith = (block: Record<string, unknown>) => {
  const doc = documentJson(20);
  (doc.root.children as unknown[])[2] = block;
  return doc;
};

/** The top-level blocks: type, indent and text. */
const shape = (editor: LexicalEditor) =>
  editor.read(() =>
    $getRoot()
      .getChildren()
      .slice(0, 4)
      .map((node) => [
        node.getType(),
        $isElementNode(node) ? node.getIndent() : 0,
        node.getTextContent(),
      ]),
  );

/** A collapsed caret at the start of the first text of top-level block `index`. */
function caretAtStart(editor: LexicalEditor, index: number) {
  editor.update(
    () => {
      const block = $getRoot().getChildAtIndex(index);
      const text = $isElementNode(block) ? block.getFirstDescendant() : null;
      if (!$isTextNode(text)) return;
      const selection = $createRangeSelection();
      selection.anchor.set(text.getKey(), 0, 'text');
      selection.focus.set(text.getKey(), 0, 'text');
      $setSelection(selection);
    },
    { discrete: true },
  );
}

const backspace = () => new KeyboardEvent('keydown', { cancelable: true, key: 'Backspace' });

/** The standard surface: one editor with its own root. */
async function standard(doc: unknown) {
  const element = document.body.appendChild(document.createElement('div'));
  const kernel: IEditor = Editor.createEditor().registerPlugins([MarkdownPlugin, CommonPlugin]);
  const editor = kernel.setRootElement(element);
  kernel.setDocument('json', doc as never, { keepId: true });
  await settle();
  cleanups.push(() => kernel.destroy());
  caretAtStart(editor, 2);
  await act(() => {
    editor.dispatchCommand(KEY_BACKSPACE_COMMAND, backspace());
  });
  await settle();
  return shape(editor);
}

/** The virtualized surface: the key goes to the island rendering the block. */
async function virtualized(doc: unknown) {
  const kernel: IEditor = Editor.createEditor();
  const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
  roots.push(root);
  await act(async () =>
    root.render(
      <ReactEditor editor={kernel}>
        <ReactVirtualizedPlainText
          content={doc as never}
          editable
          estimateBlockHeight={() => 100}
          overscan={0}
          preserveCapacity={0}
          scrollContainer={layout.viewport}
        />
      </ReactEditor>,
    ),
  );
  for (let i = 0; i < 50 && !getBlockLocator(kernel.getLexicalEditor()); i++) await settle(10);
  await settle();
  const master = kernel.getLexicalEditor()!;
  const island = getBlockLocator(master)!.editorOf('b2')!;
  island.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  caretAtStart(island, 0);
  await act(() => {
    island.dispatchCommand(KEY_BACKSPACE_COMMAND, backspace());
  });
  await settle();
  return shape(master);
}

beforeEach(() => {
  installResizeObservers();
  layout = installLayout({ blockHeight: 100, viewportHeight: 600 });
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
});
afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  cleanups.splice(0).forEach((cleanup) => cleanup());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('the virtualized surface edits like the standard editor', () => {
  it.each(Object.keys(blocks))('Backspace at the start of a %s', async (name) => {
    const expected = await standard(docWith(blocks[name]()));
    const actual = await virtualized(docWith(blocks[name]()));
    expect(actual).toEqual(expected);
  });
});
