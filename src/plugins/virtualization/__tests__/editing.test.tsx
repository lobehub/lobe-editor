import {
  $createRangeSelection,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  INSERT_PARAGRAPH_COMMAND,
  KEY_ARROW_DOWN_COMMAND,
  KEY_BACKSPACE_COMMAND,
  type LexicalEditor,
  UNDO_COMMAND,
} from 'lexical';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { $createParagraphNode, $createTextNode } from 'lexical';
import type { IEditor } from '@/types';

import type { EditorRecycler } from '../core/recycler';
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

async function render({
  blocks = 30,
  editable = true,
  preserveCapacity = 0,
}: { blocks?: number; editable?: boolean; preserveCapacity?: number } = {}) {
  const kernel: IEditor = Editor.createEditor();
  const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
  roots.push(root);
  await act(async () =>
    root.render(
      <ReactEditor editor={kernel}>
        <ReactVirtualizedPlainText
          content={documentJson(blocks)}
          editable={editable}
          estimateBlockHeight={() => 100}
          overscan={0}
          preserveCapacity={preserveCapacity}
          scrollContainer={layout.viewport}
        />
      </ReactEditor>,
    ),
  );
  for (let i = 0; i < 50 && !getBlockLocator(kernel.getLexicalEditor()); i++) await settle(10);
  await settle();
  const master = kernel.getLexicalEditor()!;
  const locator = getBlockLocator(master)!;
  const canvas = document.querySelector('[data-virtual-editor]') as HTMLElement & {
    virtualEditor: EditorRecycler;
  };
  return { canvas, controller: canvas.virtualEditor, kernel, locator, master };
}

/** Text of the document editor's top-level blocks. */
const masterTexts = (master: LexicalEditor) =>
  master.getEditorState().read(() =>
    $getRoot()
      .getChildren()
      .map((node) => node.getTextContent()),
  );
const masterIds = (master: LexicalEditor) =>
  (master.getEditorState().toJSON().root.children as any[]).map(
    (child) => child.$?.properties?.nodeId,
  );
const masterKeyAt = (master: LexicalEditor, index: number) =>
  master.getEditorState().read(() => $getRoot().getChildAtIndex(index)!.getKey());

/** Focus an island (the recycler follows focus to decide whose selection it mirrors). */
const focusIsland = (island: LexicalEditor) =>
  act(() => {
    island.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  });

/** Put a collapsed caret in the island's first text node at `offset` (or its end). */
function caret(island: LexicalEditor, offset?: number, blockIndex = 0) {
  island.update(
    () => {
      const block = $getRoot().getChildAtIndex(blockIndex);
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

const keyEvent = (key: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', { cancelable: true, key, ...init });

beforeEach(() => {
  installResizeObservers();
  layout = installLayout({ blockHeight: 100, viewportHeight: 600 });
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
  // jsdom ranges have no layout; Lexical measures the caret after a DOM selection update.
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
});
afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('editing on the virtualized surface', () => {
  it('renders editable islands', async () => {
    const { locator } = await render();
    const island = locator.editorOf('b1')!;
    expect(island.isEditable()).toBe(true);
    expect(island.getRootElement()!.getAttribute('contenteditable')).toBe('true');
  });

  it('writes an island edit back to the document editor in place', async () => {
    const { locator, master } = await render();
    const island = locator.editorOf('b1')!;
    const masterKey = masterKeyAt(master, 1);
    const islandKey = island.read(() => $getRoot().getFirstDescendant()!.getKey());
    caret(island);
    await type(island, '!');
    expect(masterTexts(master)[1]).toBe('Text 1!');
    expect(masterTexts(master)[2]).toBe('Text 2');
    // The document editor's block and the island's text node are both kept.
    expect(masterKeyAt(master, 1)).toBe(masterKey);
    expect(island.read(() => $getRoot().getFirstDescendant()!.getKey())).toBe(islandKey);
    expect(locator.element('b1')?.textContent).toBe('Text 1!');
  });

  it('gives a block split in an island an id minted by the document editor', async () => {
    const { locator, master } = await render();
    const island = locator.editorOf('b1')!;
    await focusIsland(island);
    caret(island, 4);
    await act(() => {
      island.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    });
    await settle();
    expect(masterTexts(master).slice(0, 4)).toEqual(['Text 0', 'Text', ' 1', 'Text 2']);
    const ids = masterIds(master);
    expect(ids[1]).toBe('b1');
    expect(ids[2]).toBeTruthy();
    expect(new Set(ids).size).toBe(ids.length);
    // The island went back to one row, and the new row is mounted with the minted id.
    expect(locator.element(ids[2])?.textContent).toBe(' 1');
    expect(locator.element('b1')?.textContent).toBe('Text');
    expect(document.querySelectorAll('[data-virtual-editor-content] > p').length).toBe(
      new Set(
        [...document.querySelectorAll<HTMLElement>('[data-virtual-editor-content] > p')].map(
          (element) => element.dataset.virtualBlockId,
        ),
      ).size,
    );
  });

  it('takes back the ids the document editor minted for new nodes', async () => {
    const { locator, master } = await render();
    const island = locator.editorOf('b1')!;
    await focusIsland(island);
    caret(island);
    await act(() => {
      island.update(
        () => {
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) return;
          // A bold run is a new text node, written back without an id.
          selection.formatText('bold');
          selection.insertText(' bold');
        },
        { discrete: true },
      );
    });
    await settle();
    const block = master.getEditorState().toJSON().root.children[1] as any;
    expect(block.children).toHaveLength(2);
    const minted = block.children[1].$?.properties?.nodeId;
    expect(minted).toBeTruthy();
    const islandBlock = island.getEditorState().toJSON().root.children[0] as any;
    expect(islandBlock.children[1].$?.properties?.nodeId).toBe(minted);
  });

  it('undoes an island edit through the document editor', async () => {
    const { locator, master } = await render();
    const island = locator.editorOf('b1')!;
    await focusIsland(island);
    caret(island);
    await type(island, ' more');
    expect(masterTexts(master)[1]).toBe('Text 1 more');
    await act(() => {
      island.dispatchCommand(UNDO_COMMAND, undefined);
    });
    await settle();
    expect(masterTexts(master)[1]).toBe('Text 1');
    expect(locator.element('b1')?.textContent).toBe('Text 1');
  });

  it('joins a block with the previous row on Backspace at its start', async () => {
    const { locator, master } = await render();
    const island = locator.editorOf('b2')!;
    await focusIsland(island);
    caret(island, 0);
    await act(() => {
      island.dispatchCommand(KEY_BACKSPACE_COMMAND, keyEvent('Backspace'));
    });
    await settle();
    const texts = masterTexts(master);
    expect(texts[1]).toBe('Text 1Text 2');
    expect(texts[2]).toBe('Text 3');
    expect(masterIds(master)).not.toContain('b2');
    expect(locator.element('b1')?.textContent).toBe('Text 1Text 2');
  });

  it('extends an island over the next row on Shift+ArrowDown at its end', async () => {
    const { controller, locator } = await render();
    const island = locator.editorOf('b1')!;
    await focusIsland(island);
    caret(island);
    await act(() => {
      island.dispatchCommand(KEY_ARROW_DOWN_COMMAND, keyEvent('ArrowDown', { shiftKey: true }));
    });
    await settle(0);
    const holder = [...controller.islands.values()].find((item) => item.ids.includes('b1'))!;
    expect(holder.ids).toEqual(['b1', 'b2']);
    // b2 renders once, inside the extended island.
    expect(locator.editorOf('b2')).toBe(island);
    const texts = [...document.querySelectorAll('[data-virtual-editor-content] > p')].map(
      (element) => element.textContent,
    );
    expect(texts.filter((text) => text === 'Text 2')).toHaveLength(1);
  });

  it('syncs a document change into a mounted island in place, keeping its caret', async () => {
    const { locator, master } = await render();
    const island = locator.editorOf('b1')!;
    const textKey = island.read(() => $getRoot().getFirstDescendant()!.getKey());
    caret(island, 5);
    await act(() => {
      master.update(
        () => {
          const text = $getRoot().getChildAtIndex(1)!;
          if ($isElementNode(text)) (text.getFirstDescendant() as any).setTextContent('New Text 1');
        },
        { discrete: true, tag: 'collaboration' },
      );
    });
    await settle();
    expect(locator.element('b1')?.textContent).toBe('New Text 1');
    expect(island.read(() => $getRoot().getFirstDescendant()!.getKey())).toBe(textKey);
    const offset = island.read(() => {
      const selection = $getSelection();
      return $isRangeSelection(selection) ? selection.anchor.offset : -1;
    });
    expect(offset).toBe(9);
  });

  it('does not pull the DOM selection into an island that a document change syncs', async () => {
    const { locator, master } = await render();
    const first = locator.editorOf('b1')!;
    const second = locator.editorOf('b3')!;
    // b1 keeps a Lexical selection from before; the caret now is in b3.
    await act(() => caret(first, 2));
    await focusIsland(second);
    await act(() => caret(second, 1));
    const root = second.getRootElement()!;
    expect(root.contains(document.getSelection()!.anchorNode)).toBe(true);
    // A peer edits b1.
    await act(() => {
      master.update(
        () => {
          const block = $getRoot().getChildAtIndex(1)!;
          if ($isElementNode(block)) (block.getFirstDescendant() as any).setTextContent('Peer 1');
        },
        { discrete: true, tag: 'collaboration' },
      );
    });
    await settle();
    expect(locator.element('b1')?.textContent).toBe('Peer 1');
    expect(root.contains(document.getSelection()!.anchorNode)).toBe(true);
  });

  it('mirrors the island selection into the document editor', async () => {
    const { locator, master } = await render();
    const island = locator.editorOf('b3')!;
    await focusIsland(island);
    await act(() => caret(island, 2));
    const point = master.read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return null;
      return {
        block: selection.anchor.getNode().getTopLevelElement()?.getIndexWithinParent(),
        offset: selection.anchor.offset,
      };
    });
    expect(point).toEqual({ block: 3, offset: 2 });
  });

  it('moves the caret into the island of a block the document editor inserted', async () => {
    const { locator, master } = await render();
    const island = locator.editorOf('b1')!;
    await focusIsland(island);
    await act(() => caret(island));
    // What a slash-menu command does: insert on the document editor and select there.
    await act(() => {
      master.update(
        () => {
          const paragraph = $createParagraphNode().append($createTextNode('Inserted'));
          $getRoot().getChildAtIndex(1)!.insertAfter(paragraph);
          paragraph.selectEnd();
        },
        { discrete: true },
      );
    });
    await settle();
    const id = masterIds(master)[2];
    const target = locator.editorOf(id)!;
    expect(target).not.toBeNull();
    const selected = target.read(() => {
      const selection = $getSelection();
      return $isRangeSelection(selection) ? selection.anchor.getNode().getTextContent() : null;
    });
    expect(selected).toBe('Inserted');
  });

  it('defers a document change while an island is composing', async () => {
    const { locator, master } = await render();
    const island = locator.editorOf('b1')!;
    const composing = vi.spyOn(island, 'isComposing').mockReturnValue(true);
    await act(() => {
      master.update(
        () => {
          const block = $getRoot().getChildAtIndex(1)!;
          if ($isElementNode(block)) (block.getFirstDescendant() as any).setTextContent('Remote');
        },
        { discrete: true, tag: 'collaboration' },
      );
    });
    await settle();
    expect(locator.element('b1')?.textContent).toBe('Text 1');
    composing.mockReturnValue(false);
    await act(() => {
      island.getRootElement()!.dispatchEvent(new CompositionEvent('compositionend'));
    });
    await settle();
    expect(locator.element('b1')?.textContent).toBe('Remote');
  });

  it('moves a row with its drag handle, keeping its node in the document editor', async () => {
    const { canvas, locator, master } = await render();
    const key = masterKeyAt(master, 1);
    const handle = locator
      .element('b1')!
      .closest('[data-virtual-editor-slot]')!
      .querySelector<HTMLElement>('[data-virtual-block-handle]')!;
    expect(handle).not.toBeNull();
    const top = canvas.getBoundingClientRect().top;
    const pointer = (type: string, clientY: number) =>
      new MouseEvent(type, { bubbles: true, button: 0, cancelable: true, clientY });
    await act(() => {
      handle.dispatchEvent(pointer('pointerdown', top + 150));
    });
    // The upper half of row 4: drop before it.
    await act(() => {
      window.dispatchEvent(pointer('pointermove', top + 420));
    });
    expect(canvas.querySelector('[data-virtual-drop-line]')).not.toBeNull();
    await act(() => {
      window.dispatchEvent(pointer('pointerup', top + 420));
    });
    await settle();
    expect(masterIds(master).slice(0, 5)).toEqual(['b0', 'b2', 'b3', 'b1', 'b4']);
    expect(masterKeyAt(master, 3)).toBe(key);
    expect(canvas.querySelector('[data-virtual-drop-line]')).toBeNull();
    expect(locator.element('b1')?.textContent).toBe('Text 1');
  });

  it('does not write a read-only island back, and keeps its local state across rebinds', async () => {
    const { locator, master } = await render({ editable: false });
    const island = locator.editorOf('b1')!;
    await act(() => {
      island.update(
        () => {
          const block = $getRoot().getFirstChild()!;
          if ($isElementNode(block)) block.setFormat('center');
        },
        { discrete: true },
      );
    });
    expect(master.getEditorState().toJSON().root.children[1]).toMatchObject({ format: '' });
    layout.viewport.scrollTop = 2500;
    await act(async () => {
      layout.viewport.dispatchEvent(new Event('scroll'));
    });
    await settle();
    expect(locator.element('b1')).toBeNull();
    layout.viewport.scrollTop = 0;
    await act(async () => {
      layout.viewport.dispatchEvent(new Event('scroll'));
    });
    await settle();
    const again = locator.editorOf('b1')!;
    expect(again.getEditorState().toJSON().root.children[0]).toMatchObject({ format: 'center' });
  });
});
