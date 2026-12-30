import {
  $createRangeSelection,
  $getRoot,
  $isElementNode,
  $setSelection,
  type LexicalEditor,
  SELECT_ALL_COMMAND,
} from 'lexical';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { BlockPlugin } from '@/plugins/block/plugin';
import { IBlockMenuService } from '@/plugins/block/service';
import { ReactToolbarPlugin } from '@/plugins/toolbar/react';
import type { IEditor, IEditorKernel } from '@/types';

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

async function render(kernel: IEditor, children?: ReactNode) {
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
        {children}
      </ReactEditor>,
    ),
  );
  for (let i = 0; i < 50 && !getBlockLocator(kernel.getLexicalEditor()); i++) await settle(10);
  await settle();
  const master = kernel.getLexicalEditor()!;
  return { locator: getBlockLocator(master)!, master };
}

const texts = (master: LexicalEditor) =>
  master.read(() =>
    $getRoot()
      .getChildren()
      .map((node) => node.getTextContent()),
  );

/** Select the first `length` characters of the island's first block, in the DOM and in Lexical. */
async function selectText(island: LexicalEditor, length: number) {
  await act(() => {
    island.getRootElement()!.focus();
  });
  const text = island.getRootElement()!.querySelector('[data-lexical-text]')!.firstChild!;
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(text, length);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  await act(() => {
    island.update(
      () => {
        const block = $getRoot().getFirstChild();
        const node = $isElementNode(block) ? block.getFirstDescendant() : null;
        if (!node) return;
        const selection = $createRangeSelection();
        selection.anchor.set(node.getKey(), 0, 'text');
        selection.focus.set(node.getKey(), length, 'text');
        $setSelection(selection);
      },
      { discrete: true },
    );
  });
  await settle(20);
}

beforeEach(() => {
  installResizeObservers();
  layout = installLayout({ blockHeight: 100, viewportHeight: 600 });
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
  Range.prototype.getBoundingClientRect ??= () => new DOMRect(10, 120, 40, 20);
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
});
afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = '';
  window.getSelection()?.removeAllRanges();
  vi.restoreAllMocks();
});

describe('floating format toolbar over islands', () => {
  it('shows over a text selection in an island and hides when it collapses', async () => {
    const kernel = Editor.createEditor();
    const { locator } = await render(
      kernel,
      <ReactToolbarPlugin>
        <span data-testid="format">B</span>
      </ReactToolbarPlugin>,
    );
    const toolbar = () => document.querySelector('[data-testid="format"]')!.parentElement!;
    const island = locator.editorOf('b1')!;

    await selectText(island, 4);
    expect(toolbar().style.opacity).toBe('1');

    await selectText(island, 0);
    expect(toolbar().style.opacity).toBe('0');
  });

  it('hides while the whole document is selected', async () => {
    const kernel = Editor.createEditor();
    const { locator } = await render(
      kernel,
      <ReactToolbarPlugin>
        <span data-testid="format">B</span>
      </ReactToolbarPlugin>,
    );
    const toolbar = () => document.querySelector('[data-testid="format"]')!.parentElement!;
    const island = locator.editorOf('b1')!;
    await selectText(island, 4);
    expect(toolbar().style.opacity).toBe('1');

    // Cmd+A twice: the block, then the whole document (the island keeps its DOM selection).
    const cmdA = () => new KeyboardEvent('keydown', { cancelable: true, key: 'a', metaKey: true });
    await act(() => {
      island.dispatchCommand(SELECT_ALL_COMMAND, cmdA());
      island.dispatchCommand(SELECT_ALL_COMMAND, cmdA());
    });
    await settle();
    expect(locator.container!.querySelector('[data-document-selected]')).not.toBeNull();
    expect(toolbar().style.opacity).toBe('0');
  });
});

describe('block menu over islands', () => {
  /** Press and release the row's handle without moving: a click, not a drag. */
  async function clickHandle(blockElement: HTMLElement) {
    const handle = [...document.querySelectorAll<HTMLElement>('[data-virtual-block-handle]')].find(
      (item) => item.parentElement!.contains(blockElement),
    )!;
    await act(() => {
      handle.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 4, clientY: 150 }),
      );
    });
    await act(() => {
      window.dispatchEvent(new MouseEvent('pointerup', { button: 0, clientX: 4, clientY: 150 }));
    });
    await settle(20);
  }

  it("opens the document editor's block menu on a row and runs an item on that block", async () => {
    const kernel = Editor.createEditor().registerPlugins([BlockPlugin]);
    const { locator, master } = await render(kernel);
    const onClick = vi.fn();
    (kernel as IEditorKernel)
      .requireService(IBlockMenuService)!
      .registerMenu({ key: 'test', label: 'Test item', onClick });

    await clickHandle(locator.element('b1')!);
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.map((item) => item.textContent)).toEqual(
      expect.arrayContaining(['Test item', 'Delete block']),
    );

    await act(() => {
      items.find((item) => item.textContent === 'Test item')!.click();
    });
    const context = onClick.mock.calls[0][0];
    expect(context.editor).not.toBe(kernel);
    expect(context.editor.getLexicalEditor()).toBe(locator.editorOf('b1'));
    expect(context.blockElement).toBe(locator.element('b1'));

    await clickHandle(locator.element('b1')!);
    await act(() => {
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
        .find((item) => item.textContent === 'Delete block')!
        .click();
    });
    await settle();
    expect(texts(master)).not.toContain('Text 1');
    expect(texts(master)).toHaveLength(29);
    // Focus moves to the row that took its place, so Cmd+Z can undo the deletion.
    const focused = document.activeElement as HTMLElement;
    expect(focused.closest('[data-virtual-editor]')).not.toBeNull();
    expect(focused.textContent).toBe('Text 2');
  });
});

describe('block action buttons over islands', () => {
  it("renders the document editor's action buttons on a row and runs them on its block", async () => {
    const kernel = Editor.createEditor().registerPlugins([BlockPlugin]);
    const onClick = vi.fn();
    const { locator } = await render(kernel);
    await act(() => {
      (kernel as IEditorKernel)
        .requireService(IBlockMenuService)!
        .registerActionButton({ icon: 'plus', key: 'add', onClick, title: 'Add block below' });
    });
    await settle();
    const button = [
      ...document.querySelectorAll<HTMLElement>('[data-virtual-block-action="add"]'),
    ].find((item) => item.closest('[data-virtual-editor-slot]')!.contains(locator.element('b1')))!;
    expect(button.getAttribute('aria-label')).toBe('Add block below');
    await act(() => {
      button.click();
    });
    const context = onClick.mock.calls[0][0];
    expect(context.editor.getLexicalEditor()).toBe(locator.editorOf('b1'));
    expect(context.blockElement).toBe(locator.element('b1'));
  });
});

describe('block anchor padding over islands', () => {
  // The document editor's `anchorPadding` must reach every island root: islands carry the block
  // plugin's padding rule, and without the variable they fall back to the 54px default, which
  // pushes the body off the column the title and other chrome align to.
  it('sets the configured anchor padding on every island root', async () => {
    const kernel = Editor.createEditor().registerPlugins([[BlockPlugin, { anchorPadding: 0 }]]);
    await render(kernel);
    const islands = [...document.querySelectorAll<HTMLElement>('[data-virtual-editor-content]')];
    expect(islands.length).toBeGreaterThan(0);
    expect(
      islands.map((island) => island.style.getPropertyValue('--lobe-block-anchor-padding')),
    ).toEqual(islands.map(() => '0px'));
  });
});
