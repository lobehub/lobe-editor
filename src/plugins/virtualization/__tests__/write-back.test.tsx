import {
  $createRangeSelection,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  ElementNode,
  INSERT_PARAGRAPH_COMMAND,
  type LexicalEditor,
  type TextNode,
} from 'lexical';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { $getNodeId, $setNodeId } from '@/plugins/common/node/node-id';
import type { IEditor } from '@/types';

import { getBlockLocator } from '../locator/registry';
import { ReactVirtualizedPlainText } from '../react';
import { installLayout, installResizeObservers } from './dom-harness';
import { documentJson } from './fixtures';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let layout: ReturnType<typeof installLayout>;
let roots: Root[] = [];
const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

async function render(blocks = 30) {
  const kernel: IEditor = Editor.createEditor();
  const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
  roots.push(root);
  await act(async () =>
    root.render(
      <ReactEditor editor={kernel}>
        <ReactVirtualizedPlainText
          content={documentJson(blocks)}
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
  return { locator: getBlockLocator(master)!, master };
}

const focusIsland = (island: LexicalEditor) =>
  act(() => {
    island.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  });

function caret(island: LexicalEditor, offset?: number) {
  island.update(
    () => {
      const block = $getRoot().getFirstChild();
      const text = $isElementNode(block) ? block.getFirstDescendant() : null;
      if (!$isTextNode(text)) return;
      const at = offset ?? text.getTextContentSize();
      const selection = $createRangeSelection();
      selection.anchor.set(text.getKey(), at, 'text');
      selection.focus.set(text.getKey(), at, 'text');
      $setSelection(selection);
    },
    { discrete: true },
  );
}

const type = (island: LexicalEditor, text: string) =>
  act(() => {
    island.update(
      () => {
        const selection = $getSelection();
        if ($isRangeSelection(selection)) selection.insertText(text);
      },
      { discrete: true },
    );
  });

/** The document's text computed from its nodes, not from any cache. */
const freshText = (master: LexicalEditor) =>
  master.getEditorState().read(() => ElementNode.prototype.getTextContent.call($getRoot()));
const cachedText = (master: LexicalEditor) =>
  master.getEditorState().read(() => $getRoot().getTextContent());
const allIds = (master: LexicalEditor) =>
  master.getEditorState().read(() => {
    const ids: string[] = [];
    const visit = (node: ElementNode) =>
      node.getChildren().forEach((child) => {
        ids.push($getNodeId(child) ?? '');
        if ($isElementNode(child)) visit(child);
      });
    visit($getRoot());
    return ids;
  });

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
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('island write-back', () => {
  it('commits a keystroke to the document editor once, with the caret', async () => {
    const { locator, master } = await render();
    const island = locator.editorOf('b1')!;
    await focusIsland(island);
    caret(island, 4);
    await type(island, 'x');
    await settle();
    let commits = 0;
    const stop = master.registerUpdateListener(() => commits++);
    await type(island, 'y');
    stop();
    expect(commits).toBe(1);
    const caretAt = master.getEditorState().read(() => {
      const selection = $getSelection();
      return $isRangeSelection(selection)
        ? [selection.anchor.getNode().getTextContent(), selection.anchor.offset]
        : null;
    });
    expect(caretAt).toEqual(['Textxy 1', 6]);
  });

  it('keeps the text a listener hears whole and current', async () => {
    const { locator, master } = await render();
    const heard: string[] = [];
    master.registerTextContentListener((text) => heard.push(text));
    const island = locator.editorOf('b1')!;
    await focusIsland(island);
    caret(island);
    await type(island, '!');
    expect(heard.at(-1)).toBe(freshText(master));
    expect(heard.at(-1)).toContain('Text 1!\n\nText 2');
    // After the commit, reads of the text are not served from the cache.
    expect(cachedText(master)).toBe(freshText(master));
    // A change that skips transforms (a collaboration pull) is heard too.
    master.update(
      () => {
        const block = $getRoot().getChildAtIndex(7) as ElementNode;
        (block.getFirstChild() as TextNode).setTextContent('Remote 7');
      },
      { discrete: true, skipTransforms: true },
    );
    expect(heard.at(-1)).toContain('Remote 7');
    expect(heard.at(-1)).toBe(freshText(master));
    // A new block (Enter) and typing after it.
    await act(() => {
      island.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    });
    await settle();
    expect(heard.at(-1)).toBe(freshText(master));
    await type(locator.editorOf('b1')!, '?');
    expect(heard.at(-1)).toBe(freshText(master));
    expect(cachedText(master)).toBe(freshText(master));
  });

  it('repairs the ids of the block it writes back against the whole document', async () => {
    const { locator, master } = await render();
    const island = locator.editorOf('b1')!;
    await focusIsland(island);
    caret(island);
    // The island's text node takes the id of a text node in another row.
    await act(() => {
      island.update(
        () => {
          const text = ($getRoot().getFirstChild() as ElementNode).getFirstChild()!;
          $setNodeId(text, 'b5-t0');
          (text as TextNode).setTextContent('Text 1 copied');
        },
        { discrete: true },
      );
    });
    await settle();
    const ids = allIds(master);
    expect(new Set(ids).size).toBe(ids.length);
    // The row that had the id keeps it; the written block's text got a new one, back in the island.
    const textIdOf = (block: number) =>
      master
        .getEditorState()
        .read(() =>
          $getNodeId(($getRoot().getChildAtIndex(block) as ElementNode).getFirstChild()!),
        );
    expect(textIdOf(5)).toBe('b5-t0');
    const minted = textIdOf(1);
    expect(minted).not.toBe('b5-t0');
    expect(
      island
        .getEditorState()
        .read(() => $getNodeId(($getRoot().getFirstChild() as ElementNode).getFirstChild()!)),
    ).toBe(minted);
  });
});
