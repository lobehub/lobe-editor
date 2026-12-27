import { $getRoot, $getSelection, $isRangeSelection, type LexicalEditor } from 'lexical';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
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

async function render(editable = true) {
  const kernel: IEditor = Editor.createEditor();
  const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
  roots.push(root);
  await act(async () =>
    root.render(
      <ReactEditor editor={kernel}>
        <ReactVirtualizedPlainText
          content={documentJson(30)}
          editable={editable}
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
  const canvas = document.querySelector('[data-virtual-editor]') as HTMLElement & {
    virtualEditor: EditorRecycler;
  };
  return { canvas, locator: getBlockLocator(master)!, master };
}

/** The island's caret: [text, offset] in its first block, or null. */
const caretOf = (island: LexicalEditor) =>
  island.getEditorState().read(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection) || !selection.isCollapsed()) return null;
    return [selection.anchor.getNode().getTextContent(), selection.anchor.offset] as const;
  });

/** A press at client point (x, y) on `target`. */
const press = (target: Element, x: number, y: number) => {
  const event = new MouseEvent('mousedown', {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
};

/** Client y in the middle of row `index` (rows are 100px, the viewport is not scrolled). */
const rowY = (canvas: HTMLElement, index: number) =>
  canvas.getBoundingClientRect().top + index * 100 + 50;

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
  Reflect.deleteProperty(document, 'caretRangeFromPoint');
});

describe('a press beside the rows of a virtualized page', () => {
  it('puts the caret in the row beside the press, at its start or end', async () => {
    const { canvas, locator } = await render();
    // Left of the text, in the scroll pane's own blank area.
    const left = press(layout.viewport, -10, rowY(canvas, 3));
    await settle();
    expect(left.defaultPrevented).toBe(true);
    const island = locator.editorOf('b3')!;
    expect(document.activeElement).toBe(island.getRootElement());
    expect(caretOf(island)).toEqual(['Text 3', 0]);
    // Right of it: the end of the row.
    press(layout.viewport, 900, rowY(canvas, 4));
    await settle();
    const next = locator.editorOf('b4')!;
    expect(document.activeElement).toBe(next.getRootElement());
    expect(caretOf(next)).toEqual(['Text 4', 6]);
  });

  it('puts the caret where the browser finds the nearest character', async () => {
    const { canvas, locator } = await render();
    const island = locator.editorOf('b2')!;
    const text = island.getRootElement()!.querySelector('span')!.firstChild!;
    const caretRangeFromPoint = vi.fn(() => {
      const range = document.createRange();
      range.setStart(text, 2);
      return range;
    });
    Object.defineProperty(document, 'caretRangeFromPoint', {
      configurable: true,
      value: caretRangeFromPoint,
    });
    press(canvas, -10, rowY(canvas, 2));
    await settle();
    // Asked inside the island's box, at the same height.
    const [x, y] = caretRangeFromPoint.mock.calls[0] as unknown as [number, number];
    expect(x).toBeGreaterThanOrEqual(island.getRootElement()!.getBoundingClientRect().left);
    expect(y).toBe(rowY(canvas, 2));
    expect(document.activeElement).toBe(island.getRootElement());
    expect(caretOf(island)).toEqual(['Text 2', 2]);
  });

  it('is available to a host for its own blank areas (locator.focusAt)', async () => {
    const { canvas, locator } = await render();
    expect(locator.focusAt?.(-10, rowY(canvas, 5))).toBe(true);
    await settle();
    expect(document.activeElement).toBe(locator.editorOf('b5')!.getRootElement());
  });

  it('leaves a read-only page, and presses on controls, alone', async () => {
    const { canvas } = await render(false);
    const event = press(layout.viewport, -10, rowY(canvas, 3));
    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves presses on controls in the gutter alone', async () => {
    const { canvas } = await render();
    const button = canvas
      .querySelector('[data-virtual-editor-slot]')!
      .appendChild(document.createElement('button'));
    const event = press(button, -10, rowY(canvas, 0));
    expect(event.defaultPrevented).toBe(false);
  });

  it('leaves presses above the rows alone', async () => {
    const { canvas, master } = await render();
    const event = press(layout.viewport, 10, canvas.getBoundingClientRect().top - 20);
    expect(event.defaultPrevented).toBe(false);
    expect(master.getEditorState().read(() => $getRoot().getChildrenSize())).toBe(30);
  });
});
