import {
  $createRangeSelection,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_LEFT_COMMAND,
  KEY_ARROW_RIGHT_COMMAND,
  KEY_ARROW_UP_COMMAND,
  type LexicalCommand,
  type LexicalEditor,
} from 'lexical';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import type { IEditor } from '@/types';

import { getBlockLocator } from '../locator/registry';
import { ReactVirtualizedPlainText } from '../react';
import { installLayout, installResizeObservers } from './dom-harness';
import { documentJson } from './fixtures';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let layout: ReturnType<typeof installLayout>;
let roots: Root[] = [];
/** The visual line (0 = first) a caret range in a block reports, for the tests that need two. */
let caretLine = 0;
const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

async function render() {
  const kernel: IEditor = Editor.createEditor();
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
  return getBlockLocator(kernel.getLexicalEditor()!)!;
}

/** Focus the island and put a collapsed caret at `offset` of its first text. */
async function caretIn(island: LexicalEditor, offset: number) {
  await act(() => {
    island.getRootElement()!.focus();
    island.update(
      () => {
        const block = $getRoot().getFirstChild();
        const text = $isElementNode(block) ? block.getFirstDescendant() : null;
        if (!$isTextNode(text)) return;
        const selection = $createRangeSelection();
        selection.anchor.set(text.getKey(), offset, 'text');
        selection.focus.set(text.getKey(), offset, 'text');
        $setSelection(selection);
      },
      { discrete: true },
    );
  });
}

const caretOf = (island: LexicalEditor | null) =>
  island?.read(() => {
    const selection = $getSelection();
    return $isRangeSelection(selection) && selection.isCollapsed() ? selection.anchor.offset : null;
  }) ?? null;

async function press(island: LexicalEditor, command: LexicalCommand<KeyboardEvent>, key: string) {
  const event = new KeyboardEvent('keydown', { cancelable: true, key });
  let handled = false;
  await act(() => {
    handled = island.dispatchCommand(command, event);
  });
  await settle();
  return handled;
}

beforeEach(() => {
  installResizeObservers();
  layout = installLayout({ blockHeight: 100, viewportHeight: 600 });
  caretLine = 0;
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
  // A caret is a 20px line inside its block: line `caretLine` of it.
  Range.prototype.getBoundingClientRect = function (this: Range) {
    const block = layout.topLevelBlock(this.startContainer);
    // Between blocks (beside a block decorator) a collapsed range measures nothing.
    if (!block) return layout.rect(0, 0, 0);
    return layout.rect(layout.topOf(block) + caretLine * 20, 20, 1);
  };
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
});
afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('arrow keys across blocks on the virtualized surface', () => {
  it('ArrowUp on the first line goes to the previous block, keeping the column', async () => {
    const locator = await render();
    await caretIn(locator.editorOf('b2')!, 3);
    expect(await press(locator.editorOf('b2')!, KEY_ARROW_UP_COMMAND, 'ArrowUp')).toBe(true);
    expect(caretOf(locator.editorOf('b1'))).toBe(3);
    expect(locator.editorOf('b1')!.getRootElement()!.contains(document.activeElement)).toBe(true);
  });

  it('ArrowUp below the first line is left to the browser, which moves the caret up a line', async () => {
    const locator = await render();
    const island = locator.editorOf('b2')!;
    await caretIn(island, 3);
    caretLine = 2;
    let handled = true;
    await act(() => {
      handled = island.dispatchCommand(
        KEY_ARROW_UP_COMMAND,
        new KeyboardEvent('keydown', { cancelable: true, key: 'ArrowUp' }),
      );
      // The browser's default action: the caret goes up a line.
      caretLine = 1;
    });
    await settle();
    expect(handled).toBe(false);
    expect(island.getRootElement()!.contains(document.activeElement)).toBe(true);
  });

  it('ArrowUp where the browser cannot go up (an inline image above the text) goes to the previous block', async () => {
    const locator = await render();
    await caretIn(locator.editorOf('b2')!, 3);
    // Below the block's top by more than a line, but the browser leaves the caret on its line.
    caretLine = 2;
    await press(locator.editorOf('b2')!, KEY_ARROW_UP_COMMAND, 'ArrowUp');
    expect(locator.editorOf('b1')!.getRootElement()!.contains(document.activeElement)).toBe(true);
    expect(caretOf(locator.editorOf('b1'))).toBe(3);
  });

  it('ArrowDown on the last line goes to the next block, keeping the column', async () => {
    const locator = await render();
    await caretIn(locator.editorOf('b1')!, 2);
    // The block is 100px tall, five 20px lines: the caret is on the last one.
    caretLine = 4;
    expect(await press(locator.editorOf('b1')!, KEY_ARROW_DOWN_COMMAND, 'ArrowDown')).toBe(true);
    expect(caretOf(locator.editorOf('b2'))).toBe(2);
  });

  it('ArrowLeft at a block start goes to the end of the previous block', async () => {
    const locator = await render();
    await caretIn(locator.editorOf('b2')!, 0);
    expect(await press(locator.editorOf('b2')!, KEY_ARROW_LEFT_COMMAND, 'ArrowLeft')).toBe(true);
    expect(caretOf(locator.editorOf('b1'))).toBe('Text 1'.length);
  });

  it('ArrowRight at a block end goes to the start of the next block', async () => {
    const locator = await render();
    await caretIn(locator.editorOf('b1')!, 'Text 1'.length);
    expect(await press(locator.editorOf('b1')!, KEY_ARROW_RIGHT_COMMAND, 'ArrowRight')).toBe(true);
    expect(caretOf(locator.editorOf('b2'))).toBe(0);
  });

  it('ArrowDown from a caret on the island root after its block (an image block) goes to the next block', async () => {
    const locator = await render();
    const island = locator.editorOf('b1')!;
    await act(() => {
      island.getRootElement()!.focus();
      island.update(
        () => {
          const selection = $createRangeSelection();
          selection.anchor.set('root', 1, 'element');
          selection.focus.set('root', 1, 'element');
          $setSelection(selection);
        },
        { discrete: true },
      );
    });
    expect(await press(island, KEY_ARROW_DOWN_COMMAND, 'ArrowDown')).toBe(true);
    expect(locator.editorOf('b2')!.getRootElement()!.contains(document.activeElement)).toBe(true);
  });
});
