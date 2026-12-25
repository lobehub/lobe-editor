import {
  $isTableCellNode,
  $isTableNode,
  $isTableRowNode,
  TableCellHeaderStates,
} from '@lexical/table';
import { $getRoot } from 'lexical';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';

import Editor, { resetRandomKey } from '@/editor-kernel';
import { CommonPlugin } from '@/plugins/common';
import { LitexmlPlugin } from '@/plugins/litexml';
import { MarkdownPlugin } from '@/plugins/markdown';
import { LexicalRenderer } from '@/renderer';
import type { IEditor } from '@/types';

import { TablePlugin } from '../plugin';

const MARKDOWN = '| Plan | Seats |\n| --- | ---: |\n| Free | 1 |\n| Pro | 10 |\n';

const createKernelEditor = () => {
  const editor = Editor.createEditor();
  editor.registerPlugins([LitexmlPlugin, MarkdownPlugin, CommonPlugin, TablePlugin]);
  editor.initNodeEditor();
  return editor;
};

const readHeaderStates = (editor: IEditor) =>
  editor
    .getLexicalEditor()!
    .getEditorState()
    .read(() => {
      const table = $getRoot().getChildren().find($isTableNode)!;
      return table
        .getChildren()
        .filter($isTableRowNode)
        .map((row) =>
          row
            .getChildren()
            .filter($isTableCellNode)
            .map((cell) => cell.getHeaderStyles()),
        );
    });

// A GFM table always has a header row (the row above the delimiter).
describe('markdown table header row', () => {
  let editor: IEditor;

  beforeEach(() => {
    resetRandomKey();
    editor = createKernelEditor();
  });

  it('imports the first row as header cells and the rest as body cells', () => {
    editor.setDocument('markdown', MARKDOWN);
    expect(readHeaderStates(editor)).toEqual([
      [TableCellHeaderStates.ROW, TableCellHeaderStates.ROW],
      [TableCellHeaderStates.NO_STATUS, TableCellHeaderStates.NO_STATUS],
      [TableCellHeaderStates.NO_STATUS, TableCellHeaderStates.NO_STATUS],
    ]);
  });

  it('exports the same markdown as before the header row was marked', () => {
    editor.setDocument('markdown', MARKDOWN);
    // Output of the writer before this change (it pads columns).
    expect(editor.getDocument('markdown')).toBe(
      '| Plan | Seats |\n| ---- | ----: |\n| Free |     1 |\n| Pro  |    10 |\n',
    );
  });

  it('renders the header row with the header class in LexicalRenderer', () => {
    editor.setDocument('markdown', MARKDOWN);
    const html = renderToStaticMarkup(
      createElement(LexicalRenderer, { value: editor.getDocument('json') as any }),
    );
    expect(html.match(/editor_table_cell_header/g)).toHaveLength(2);
  });
});
