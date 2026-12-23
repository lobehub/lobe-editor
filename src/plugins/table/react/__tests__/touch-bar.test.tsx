import { $isTableCellNode, $isTableNode } from '@lexical/table';
import { $getRoot, type LexicalEditor } from 'lexical';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import Editor from '@/editor-kernel';
import { CommonPlugin } from '@/plugins/common';
import { LitexmlPlugin } from '@/plugins/litexml';
import { MarkdownPlugin } from '@/plugins/markdown';
import type { IEditor } from '@/types';

import { TablePlugin } from '../../plugin';
import TableTouchBar from '../TableTouchBar';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

globalThis.ResizeObserver ??= class {
  disconnect() {}
  observe() {}
  unobserve() {}
} as unknown as typeof ResizeObserver;

Range.prototype.getBoundingClientRect ??= () => new DOMRect();
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;

const LABELS = { deleteRow: 'Delete row', insertColumn: 'Insert column', insertRow: 'Insert row' };

const setPointer = (coarse: boolean) => {
  window.matchMedia = ((query: string) => ({
    addEventListener: () => {},
    matches: coarse && query.includes('coarse'),
    media: query,
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
};

const tableShape = (lexical: LexicalEditor) =>
  lexical.getEditorState().read(() => {
    const table = $getRoot().getChildren().find($isTableNode)!;
    return {
      cols: (table.getFirstChildOrThrow() as any).getChildrenSize(),
      rows: table.getChildrenSize(),
    };
  });

describe('TableTouchBar', () => {
  let editor: IEditor;
  let lexical: LexicalEditor;
  let editorRoot: HTMLDivElement;
  let host: HTMLDivElement;
  let root: Root;
  const originalMatchMedia = window.matchMedia;

  const placeCaretInCell = (rowIndex: number, cellIndex: number) => {
    editorRoot.focus();
    lexical.update(
      () => {
        const table = $getRoot().getChildren().find($isTableNode)!;
        const row = (table.getChildAtIndex(rowIndex) as any)!;
        const cell = row.getChildAtIndex(cellIndex);
        if ($isTableCellNode(cell)) cell.selectEnd();
      },
      { discrete: true },
    );
  };

  const mountBar = async () => {
    await act(async () => {
      root.render(<TableTouchBar editor={lexical} labels={LABELS} />);
    });
  };

  const button = (label: string) =>
    document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

  beforeEach(() => {
    setPointer(true);
    editor = Editor.createEditor();
    editor.registerPlugins([LitexmlPlugin, CommonPlugin, MarkdownPlugin, TablePlugin]);
    editor.initNodeEditor();
    lexical = editor.getLexicalEditor()!;
    editorRoot = document.createElement('div');
    editorRoot.contentEditable = 'true';
    editorRoot.tabIndex = 0;
    document.body.append(editorRoot);
    lexical.setRootElement(editorRoot);
    editor.setDocument('markdown', '| a | b |\n| --- | --- |\n| 1 | 2 |\n');
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    lexical.setRootElement(null);
    editorRoot.remove();
    window.matchMedia = originalMatchMedia;
  });

  it('stays hidden while the caret is outside a table', async () => {
    await mountBar();
    expect(button('Insert row')).toBeNull();
  });

  it('stays hidden on a fine pointer', async () => {
    setPointer(false);
    await mountBar();
    await act(async () => placeCaretInCell(1, 0));
    expect(button('Insert row')).toBeNull();
  });

  it('inserts a row below the caret row', async () => {
    await mountBar();
    await act(async () => placeCaretInCell(1, 0));
    expect(button('Insert row')).not.toBeNull();

    await act(async () => button('Insert row')!.click());
    expect(tableShape(lexical)).toEqual({ cols: 2, rows: 3 });
  });

  it('inserts a column after the caret column', async () => {
    await mountBar();
    await act(async () => placeCaretInCell(1, 0));

    await act(async () => button('Insert column')!.click());
    expect(tableShape(lexical)).toEqual({ cols: 3, rows: 2 });
  });

  it('scrolls the caret clear of the bar', async () => {
    const scrolled: Array<{ element: Element; margin: string }> = [];
    const originalScroll = Element.prototype.scrollIntoView;
    const originalRect = Element.prototype.getBoundingClientRect;
    Element.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled.push({ element: this, margin: this.style.scrollMarginBottom });
    };
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this.getAttribute('role') === 'toolbar') {
        return { ...new DOMRect(0, 600, 300, 46), bottom: 646, top: 600 } as DOMRect;
      }
      return { ...new DOMRect(0, 590, 100, 30), bottom: 620, top: 590 } as DOMRect;
    };

    try {
      await mountBar();
      await act(async () => placeCaretInCell(1, 0));
      await act(async () => {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      });

      expect(scrolled.length).toBeGreaterThan(0);
      const last = scrolled.at(-1)!;
      expect(editorRoot.contains(last.element)).toBe(true);
      expect(Number.parseFloat(last.margin)).toBeGreaterThanOrEqual(window.innerHeight - 600);
    } finally {
      Element.prototype.scrollIntoView = originalScroll;
      Element.prototype.getBoundingClientRect = originalRect;
    }
  });

  it('inserts the column after the caret cell when cells are merged', async () => {
    editor.setDocument(
      'litexml',
      '<root><table><tr><td colSpan="2"><p>A</p></td><td><p>B</p></td></tr><tr><td><p>1</p></td><td><p>2</p></td><td><p>3</p></td></tr></table></root>',
    );
    await mountBar();
    await act(async () => placeCaretInCell(0, 1));

    await act(async () => button('Insert column')!.click());

    const firstRow = lexical.getEditorState().read(() => {
      const table = $getRoot().getChildren().find($isTableNode)!;
      return (table.getFirstChildOrThrow() as any)
        .getChildren()
        .map((cell: any) => cell.getTextContent());
    });
    expect(firstRow).toEqual(['A', 'B', '']);
  });

  it('deletes the caret row', async () => {
    await mountBar();
    await act(async () => placeCaretInCell(1, 1));

    await act(async () => button('Delete row')!.click());
    expect(tableShape(lexical)).toEqual({ cols: 2, rows: 1 });
  });
});
