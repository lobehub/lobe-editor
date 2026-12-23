import { $createHeadingNode } from '@lexical/rich-text';
import { $setBlocksType } from '@lexical/selection';
import {
  $createRangeSelection,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  COMMAND_PRIORITY_CRITICAL,
  KEY_ARROW_DOWN_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  KEY_DOWN_COMMAND,
} from 'lexical';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { SlashPlugin } from '@/plugins/slash/plugin';
import { $splitNodeContainingQuery } from '@/plugins/slash/utils/utils';
import type { IEditorKernel } from '@/types';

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
  vi.unstubAllGlobals();
});

describe('slash menu on the virtualized surface', () => {
  it('opens from the island holding the caret and inserts through the document editor', async () => {
    const triggerOpen = vi.fn();
    const kernel = Editor.createEditor() as IEditorKernel;
    kernel.registerPlugin(SlashPlugin, {
      slashOptions: [{ items: [{ key: 'h1', label: 'Heading 1' }], trigger: '/' }],
      triggerClose: vi.fn(),
      triggerOpen,
    });
    const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
    roots.push(root);
    await act(async () =>
      root.render(
        <ReactEditor editor={kernel}>
          <ReactVirtualizedPlainText
            content={documentJson(30)}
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
    const island = getBlockLocator(master)!.editorOf('b1')!;
    island.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    // The user types "/" at the end of the block (the keydown re-arms the menu).
    island.dispatchCommand(KEY_DOWN_COMMAND, new KeyboardEvent('keydown', { key: '/' }));
    await act(() => {
      island.update(
        () => {
          const text = ($getRoot().getFirstChild() as any).getFirstDescendant();
          if (!$isTextNode(text)) return;
          const selection = $createRangeSelection();
          selection.anchor.set(text.getKey(), text.getTextContentSize(), 'text');
          selection.focus.set(text.getKey(), text.getTextContentSize(), 'text');
          $setSelection(selection);
          selection.insertText(' /');
        },
        { discrete: true },
      );
    });
    await settle();
    expect(triggerOpen).toHaveBeenCalled();
    const context = triggerOpen.mock.lastCall![0];
    expect(context.trigger).toBe('/');

    // The menu's keys are registered on the document kernel; the island relays them.
    const onArrow = vi.fn(() => true);
    kernel.registerHighCommand(KEY_ARROW_DOWN_COMMAND, onArrow, COMMAND_PRIORITY_CRITICAL);
    const arrow = new KeyboardEvent('keydown', { key: 'ArrowDown' });
    expect(island.dispatchCommand(KEY_ARROW_DOWN_COMMAND, arrow)).toBe(true);
    expect(onArrow).toHaveBeenCalledWith(arrow, island);

    // Choosing an option runs on the document editor, at the selection the island mirrored.
    await act(() => {
      master.update(() => {
        $splitNodeContainingQuery(context.match)?.remove();
        const selection = $getSelection();
        if ($isRangeSelection(selection)) $setBlocksType(selection, () => $createHeadingNode('h1'));
      });
    });
    await settle();
    // A block type change makes a new node, which the document editor gives a new id.
    const id = (master.getEditorState().toJSON().root.children[1] as any).$.properties.nodeId;
    const element = getBlockLocator(master)!.element(id);
    expect(element?.tagName).toBe('H1');
    expect(element?.textContent).toBe('Text 1 ');
    const block = master.read(() => $getRoot().getChildAtIndex(1));
    expect($isElementNode(block) && block.getType()).toBe('heading');
    // The caret is back in the island rendering the heading, at its end.
    const caret = getBlockLocator(master)!
      .editorOf(id)!
      .read(() => {
        const selection = $getSelection();
        return $isRangeSelection(selection) ? selection.anchor.offset : -1;
      });
    expect(caret).toBe(7);
  });

  it('opens for a "/" typed right after Enter, in the row Enter made', async () => {
    // As in a browser, putting the DOM selection where Lexical has it makes no further update
    // (jsdom's selectionchange would make one, which hid this).
    const quiet = (event: Event) => event.stopImmediatePropagation();
    document.addEventListener('selectionchange', quiet, true);
    onTestFinished(() => document.removeEventListener('selectionchange', quiet, true));
    const events: string[] = [];
    const kernel = Editor.createEditor() as IEditorKernel;
    kernel.registerPlugin(SlashPlugin, {
      slashOptions: [{ items: [{ key: 'h1', label: 'Heading 1' }], trigger: '/' }],
      triggerClose: () => events.push('close'),
      triggerOpen: () => events.push('open'),
    });
    const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
    roots.push(root);
    await act(async () =>
      root.render(
        <ReactEditor editor={kernel}>
          <ReactVirtualizedPlainText
            content={documentJson(30)}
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
    const island = getBlockLocator(master)!.editorOf('b1')!;
    island.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await act(() => {
      island.update(
        () => {
          const text = ($getRoot().getFirstChild() as any).getFirstDescendant();
          const selection = $createRangeSelection();
          selection.anchor.set(text.getKey(), text.getTextContentSize(), 'text');
          selection.focus.set(text.getKey(), text.getTextContentSize(), 'text');
          $setSelection(selection);
        },
        { discrete: true },
      );
    });
    await act(() => {
      island.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
    });
    await settle();
    // The island splits back to one row before the next keystroke (in a browser no further update
    // arrives until the user types, and a split during the "/" update closed the menu).
    expect(island.read(() => $getRoot().getChildrenSize())).toBe(1);
    // The row Enter made: wherever it is mounted, the "/" goes to the editor holding the caret.
    const id = (master.getEditorState().toJSON().root.children[2] as any).$.properties.nodeId;
    const target = getBlockLocator(master)!.editorOf(id)!;
    events.length = 0;
    target.dispatchCommand(KEY_DOWN_COMMAND, new KeyboardEvent('keydown', { key: '/' }));
    await act(() => {
      target.update(
        () => {
          const selection = $getSelection();
          if ($isRangeSelection(selection)) selection.insertText('/');
        },
        { discrete: true },
      );
    });
    await settle();
    expect(events.at(-1)).toBe('open');
  });
});
