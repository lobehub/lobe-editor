import {
  $createRangeSelection,
  $getRoot,
  $isElementNode,
  $setSelection,
  KEY_DOWN_COMMAND,
} from 'lexical';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { BlockPlugin } from '@/plugins/block/plugin';
import { SlashPlugin } from '@/plugins/slash/plugin';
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
/** Where a range inside an island measures: x 77, on its block's line; anything else measures 0. */
const CARET_X = 77;

beforeEach(() => {
  installResizeObservers();
  layout = installLayout({ blockHeight: 100, viewportHeight: 600 });
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
  Range.prototype.getBoundingClientRect = function (this: Range) {
    const block = layout.topLevelBlock(this.startContainer);
    const inIsland = !!block?.closest('[data-virtual-editor-content]');
    return inIsland
      ? ({ ...layout.rect(layout.topOf(block!), 20, 1), left: CARET_X, x: CARET_X } as DOMRect)
      : layout.rect(0, 0, 0);
  };
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
});
afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

async function render() {
  const events: string[] = [];
  const triggerOpen = vi.fn(() => events.push('open'));
  const kernel = Editor.createEditor() as IEditorKernel;
  kernel.registerPlugin(BlockPlugin);
  kernel.registerPlugin(SlashPlugin, {
    slashOptions: [{ items: [{ key: 'h1', label: 'Heading 1' }], trigger: '/' }],
    triggerClose: () => events.push('close'),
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
  return { events, master, locator: getBlockLocator(master)!, triggerOpen };
}

/** Click the row's "+" (Add block below). */
async function clickAdd(blockElement: HTMLElement) {
  const button = [...document.querySelectorAll<HTMLElement>('[data-virtual-block-action]')].find(
    (item) => item.closest('[data-virtual-editor-slot]')!.contains(blockElement),
  )!;
  await act(() => {
    button.click();
  });
  await settle();
}

describe('the slash menu on the virtualized surface, from "+" and from typing', () => {
  it('"+" adds a block below and opens the slash menu there, which stays open', async () => {
    const { events, locator, master, triggerOpen } = await render();
    await clickAdd(locator.element('b1')!);
    // A new block after b1, holding the caret.
    const id = (master.getEditorState().toJSON().root.children[2] as any).$.properties.nodeId;
    expect(master.read(() => $getRoot().getChildAtIndex(2)!.getTextContent())).toBe('');
    expect(locator.editorOf(id)!.getRootElement()!.contains(document.activeElement)).toBe(true);
    // The browser reports the caret it placed (selectionchange): an update in the island holding
    // it, which may not be the island whose "+" opened the menu.
    const caretIsland = locator.editorOf(id)!;
    await act(() => {
      caretIsland.update(() => $getRoot().getLastChild()?.selectStart(), { discrete: true });
    });
    await settle();
    // The menu opened, at the new block, and nothing closed it afterwards.
    expect(triggerOpen).toHaveBeenCalled();
    expect(events.at(-1)).toBe('open');
    const rect = (triggerOpen.mock.lastCall as any)[0].getRect();
    expect(rect.top).toBe(layout.topOf(locator.element(id)!));
  });

  it('a "/" typed after "+" anchors the menu at the caret, measured from the island DOM', async () => {
    const { locator, master, triggerOpen } = await render();
    await clickAdd(locator.element('b1')!);
    const id = (master.getEditorState().toJSON().root.children[2] as any).$.properties.nodeId;
    const island = locator.editorOf(id)!;
    island.getRootElement()!.dispatchEvent(new InputEvent('beforeinput', { bubbles: true }));
    island.dispatchCommand(KEY_DOWN_COMMAND, new KeyboardEvent('keydown', { key: '/' }));
    await act(() => {
      island.update(
        () => {
          const block = $getRoot()
            .getChildren()
            .find((node) => $isElementNode(node) && node.getTextContent() === '');
          if (!$isElementNode(block)) return;
          const selection = $createRangeSelection();
          selection.anchor.set(block.getKey(), 0, 'element');
          selection.focus.set(block.getKey(), 0, 'element');
          $setSelection(selection);
          selection.insertText('/');
        },
        { discrete: true },
      );
    });
    await settle();
    const context = (triggerOpen.mock.lastCall as any)[0];
    expect(context.trigger).toBe('/');
    const rect = context.getRect();
    expect(rect.left).toBe(CARET_X);
    expect(rect.top).toBe(layout.topOf(locator.element(id)!));
  });
});
