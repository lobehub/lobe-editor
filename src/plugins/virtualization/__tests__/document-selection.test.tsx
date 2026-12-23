import {
  $getRoot,
  type ElementNode,
  $getSelection,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  COPY_COMMAND,
  KEY_ARROW_LEFT_COMMAND,
  KEY_BACKSPACE_COMMAND,
  KEY_ENTER_COMMAND,
  type LexicalEditor,
  PASTE_COMMAND,
  SELECT_ALL_COMMAND,
  UNDO_COMMAND,
} from 'lexical';
import { $createTableNodeWithDimensions, $isTableSelection } from '@lexical/table';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { TablePlugin } from '@/plugins/table/plugin';
import type { IEditor, IPlugin } from '@/types';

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

async function render(editable = true, blocks = 60, plugins: IPlugin[] = []) {
  const kernel: IEditor = Editor.createEditor().registerPlugins(plugins);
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
          preserveCapacity={0}
          scrollContainer={layout.viewport}
        />
      </ReactEditor>,
    ),
  );
  for (let i = 0; i < 50 && !getBlockLocator(kernel.getLexicalEditor()); i++) await settle(10);
  await settle();
  const master = kernel.getLexicalEditor()!;
  const locator = getBlockLocator(master)!;
  const island = locator.editorOf('b1')!;
  await act(() => {
    island.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  });
  const canvas = document.querySelector<HTMLElement>('[data-virtual-editor]')!;
  return { canvas, island, kernel, locator, master };
}

const texts = (master: LexicalEditor) =>
  master.read(() =>
    $getRoot()
      .getChildren()
      .map((node) => node.getTextContent()),
  );
/** Cmd+A twice: the island's block first, then (its select-all being full) the whole document. */
const pressSelectAll = (island: LexicalEditor) => {
  island.dispatchCommand(SELECT_ALL_COMMAND, key('a', { metaKey: true }));
  island.dispatchCommand(SELECT_ALL_COMMAND, key('a', { metaKey: true }));
};
const key = (name: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', { cancelable: true, key: name, ...init });

/** jsdom has no ClipboardEvent; plugins check `instanceof ClipboardEvent`. */
class TestClipboardEvent extends Event {}

/** A clipboard event with an in-memory DataTransfer. */
function clipboardEvent(type: string) {
  const data = new Map<string, string>();
  const event = new TestClipboardEvent(type, { cancelable: true }) as ClipboardEvent;
  Object.defineProperty(event, 'clipboardData', {
    value: {
      files: [] as File[],
      getData: (format: string) => data.get(format) ?? '',
      setData: (format: string, value: string) => void data.set(format, value),
      get types() {
        return [...data.keys()];
      },
    },
  });
  return { data, event };
}

beforeEach(() => {
  vi.stubGlobal('ClipboardEvent', TestClipboardEvent);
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

describe('select all on the virtualized surface', () => {
  it('selects the block first, then the whole document, mounted or not', async () => {
    const { canvas, island, master } = await render();
    const first = key('a', { metaKey: true });
    await act(() => {
      island.dispatchCommand(SELECT_ALL_COMMAND, first);
    });
    expect(island.read(() => $getSelection()?.getTextContent())).toBe('Text 1');
    expect(canvas.hasAttribute('data-document-selected')).toBe(false);
    const second = key('a', { metaKey: true });
    await act(() => {
      island.dispatchCommand(SELECT_ALL_COMMAND, second);
    });
    expect(second.defaultPrevented).toBe(true);
    const selected = master.read(() => $getSelection()?.getTextContent() ?? '');
    expect(selected.startsWith('Text 0')).toBe(true);
    expect(selected.endsWith('Text 59')).toBe(true);
    expect(canvas.hasAttribute('data-document-selected')).toBe(true);
  });

  it('keeps progressive select-all inside a table: cell, then table, then document', async () => {
    const { canvas, island, kernel, master } = await render(true, 60, [TablePlugin]);
    const locator = getBlockLocator(master)!;
    await act(() => {
      master.update(
        () => {
          const table = $createTableNodeWithDimensions(2, 2, false);
          $getRoot().getChildAtIndex(2)!.replace(table);
        },
        { discrete: true },
      );
    });
    await settle();
    void kernel;
    const tableId = (master.getEditorState().toJSON().root.children[2] as any).$.properties.nodeId;
    const tableIsland = locator.editorOf(tableId)!;
    tableIsland.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await act(() => {
      tableIsland.update(
        () => {
          const table = $getRoot().getFirstChild() as ElementNode;
          (table.getFirstDescendant()!.getParent() as ElementNode).selectStart();
        },
        { discrete: true },
      );
    });
    await act(() => {
      tableIsland.dispatchCommand(SELECT_ALL_COMMAND, key('a', { metaKey: true }));
    });
    expect(tableIsland.read(() => $isTableSelection($getSelection()))).toBe(true);
    expect(canvas.hasAttribute('data-document-selected')).toBe(false);
    // Backspace now clears the cell, not the page.
    await act(() => {
      tableIsland.dispatchCommand(KEY_BACKSPACE_COMMAND, key('Backspace'));
    });
    await settle();
    expect(texts(master)).toHaveLength(60);
    void island;
  });

  it('copies the whole document, mounted or not', async () => {
    const { island, master } = await render();
    await act(() => {
      pressSelectAll(island);
    });
    const { data, event } = clipboardEvent('copy');
    await act(() => {
      island.dispatchCommand(COPY_COMMAND, event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(data.get('text/plain')).toContain('Text 0');
    expect(data.get('text/plain')).toContain('Text 59');
    expect(data.get('application/x-lexical-editor')).toContain('Text 59');
  });

  it('copies a long document without walking the selection per node', async () => {
    const { island } = await render(true, 3000);
    await act(() => {
      pressSelectAll(island);
    });
    const { data, event } = clipboardEvent('copy');
    const started = performance.now();
    await act(() => {
      island.dispatchCommand(COPY_COMMAND, event);
    });
    expect(performance.now() - started).toBeLessThan(1500);
    expect(JSON.parse(data.get('application/x-lexical-editor')!).nodes).toHaveLength(3000);
    // Rich text for other apps (a document, an email), built without the per-node selection test.
    expect(data.get('text/html')).toContain('Text 2999');
    expect(data.get('text/html')).toContain('<p');
    expect(data.get('text/plain')).toContain('Text 2999');
  });

  it('deletes the whole document with Backspace, and undo brings it back', async () => {
    const { island, master } = await render();
    await act(() => {
      pressSelectAll(island);
    });
    await act(() => {
      island.dispatchCommand(KEY_BACKSPACE_COMMAND, key('Backspace'));
    });
    await settle();
    expect(texts(master)).toEqual(['']);
    await act(() => {
      master.dispatchCommand(UNDO_COMMAND, undefined);
    });
    await settle();
    expect(texts(master)).toHaveLength(60);
  });

  it('keeps focus on the page through Cmd+A, Backspace and undo', async () => {
    const { canvas, island, master } = await render();
    await act(() => {
      island.getRootElement()!.focus();
      pressSelectAll(island);
    });
    await act(() => {
      island.dispatchCommand(KEY_BACKSPACE_COMMAND, key('Backspace'));
    });
    await settle();
    const focused = () => document.activeElement as HTMLElement;
    expect(canvas.contains(focused())).toBe(true);
    await act(() => {
      getBlockLocator(master)!
        .editorOf((master.getEditorState().toJSON().root.children[0] as any).$.properties.nodeId)!
        .dispatchCommand(UNDO_COMMAND, undefined);
    });
    await settle();
    expect(texts(master)).toHaveLength(60);
    // The page has the focus again, with the whole document selected as before the deletion.
    expect(canvas.contains(focused())).toBe(true);
    expect(canvas.hasAttribute('data-document-selected')).toBe(true);
  });

  it('replaces the whole document with typed text', async () => {
    const { island, locator, master } = await render();
    await act(() => {
      pressSelectAll(island);
    });
    await act(() => {
      island.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, 'x');
    });
    await settle();
    expect(texts(master)).toEqual(['x']);
    const id = (master.getEditorState().toJSON().root.children[0] as any).$.properties.nodeId;
    expect(locator.element(id)?.textContent).toBe('x');
  });

  it('pastes over the whole document', async () => {
    const { island, master } = await render();
    await act(() => {
      pressSelectAll(island);
    });
    const { data, event } = clipboardEvent('paste');
    data.set('text/plain', 'pasted');
    await act(() => {
      island.dispatchCommand(PASTE_COMMAND, event);
    });
    await settle();
    expect(texts(master)).toEqual(['pasted']);
  });

  it('replaces the whole document with text typed natively (beforeinput)', async () => {
    const { canvas, island, master } = await render();
    await act(() => {
      pressSelectAll(island);
    });
    const input = new InputEvent('beforeinput', {
      bubbles: true,
      cancelable: true,
      data: 'y',
      inputType: 'insertText',
    });
    await act(() => {
      island.getRootElement()!.dispatchEvent(input);
    });
    await settle();
    expect(input.defaultPrevented).toBe(true);
    expect(texts(master)).toEqual(['y']);
    expect(canvas.hasAttribute('data-document-selected')).toBe(false);
  });

  it('replaces the whole document with an empty block on Enter', async () => {
    const { island, master } = await render();
    await act(() => {
      pressSelectAll(island);
    });
    const enter = key('Enter');
    await act(() => {
      island.dispatchCommand(KEY_ENTER_COMMAND, enter);
    });
    await settle();
    expect(enter.defaultPrevented).toBe(true);
    expect(texts(master)).toEqual(['', '']);
  });

  it('ends the document selection when an IME composition starts, leaving the document', async () => {
    const { canvas, island, master } = await render();
    await act(() => {
      pressSelectAll(island);
    });
    await act(() => {
      island
        .getRootElement()!
        .dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    });
    expect(canvas.hasAttribute('data-document-selected')).toBe(false);
    expect(texts(master)).toHaveLength(60);
    // A Backspace after that edits the block, not the page.
    await act(() => {
      island.dispatchCommand(KEY_BACKSPACE_COMMAND, key('Backspace'));
    });
    expect(texts(master).length).toBeGreaterThan(50);
  });

  it('selects and copies the whole document on a read-only page', async () => {
    const { canvas, island } = await render(false);
    // The reader selected some text in the page, then presses Cmd+A.
    const text = island.getRootElement()!.querySelector('[data-lexical-text]')!.firstChild!;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 2);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    const keydown = key('a', { bubbles: true, metaKey: true });
    await act(() => {
      document.body.dispatchEvent(keydown);
    });
    expect(keydown.defaultPrevented).toBe(true);
    expect(canvas.hasAttribute('data-document-selected')).toBe(true);
    const { data, event } = clipboardEvent('copy');
    await act(() => {
      document.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(data.get('text/plain')).toContain('Text 0');
    expect(data.get('text/plain')).toContain('Text 59');
    expect(data.get('text/html')).toContain('Text 59');
    window.getSelection()!.removeAllRanges();
  });

  it('leaves Cmd+A to the browser when the selection is outside a read-only page', async () => {
    const { canvas } = await render(false);
    window.getSelection()!.removeAllRanges();
    const keydown = key('a', { bubbles: true, metaKey: true });
    await act(() => {
      document.body.dispatchEvent(keydown);
    });
    expect(keydown.defaultPrevented).toBe(false);
    expect(canvas.hasAttribute('data-document-selected')).toBe(false);
  });

  it('ends with a caret move, leaving the document unchanged', async () => {
    const { canvas, island, master } = await render();
    await act(() => {
      pressSelectAll(island);
    });
    await act(() => {
      island.dispatchCommand(KEY_ARROW_LEFT_COMMAND, key('ArrowLeft'));
    });
    expect(canvas.hasAttribute('data-document-selected')).toBe(false);
    await act(() => {
      island.dispatchCommand(KEY_BACKSPACE_COMMAND, key('Backspace'));
    });
    expect(texts(master)).toHaveLength(60);
  });
});
