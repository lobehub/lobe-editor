// @vitest-environment node
import { $createQuoteNode, $isQuoteNode } from '@lexical/rich-text';
import { $createTableNodeWithDimensions, $isTableCellNode, $isTableRowNode } from '@lexical/table';
import type { LexicalEditor } from 'lexical';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  INSERT_LINE_BREAK_COMMAND,
} from 'lexical';
import { describe, expect, it } from 'vitest';

import Editor from '@/editor-kernel';
import { CommonPlugin } from '@/plugins/common';
import { MarkdownPlugin } from '@/plugins/markdown/plugin';
import { TablePlugin } from '@/plugins/table';
import type { IEditor, IPlugin } from '@/types';

function createKernel(plugins: IPlugin[] = [CommonPlugin, MarkdownPlugin]): IEditor {
  const kernel = Editor.createEditor();
  kernel.registerPlugins(plugins);
  kernel.initNodeEditor();
  return kernel;
}

function getLexicalEditor(kernel: IEditor): LexicalEditor {
  const editor = kernel.getLexicalEditor();
  if (!editor) {
    throw new Error('Lexical editor not initialized');
  }
  return editor;
}

function getRootChildren(kernel: IEditor): any[] {
  return (kernel.getDocument('json') as any).root.children;
}

function insertInteractiveQuote(kernel: IEditor, text = 'quoted text') {
  const editor = getLexicalEditor(kernel);
  editor.update(
    () => {
      const quote = $createQuoteNode();
      const textNode = $createTextNode(text);
      quote.append(textNode);
      $getRoot().clear().append(quote);
      textNode.selectEnd();
    },
    { discrete: true },
  );
  return editor;
}

function dispatchLineBreak(editor: LexicalEditor) {
  return editor.dispatchCommand(INSERT_LINE_BREAK_COMMAND, false);
}

function getSelectionShape(editor: LexicalEditor) {
  return editor.getEditorState().read(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) {
      return null;
    }
    const anchorNode = selection.anchor.getNode();
    return {
      anchorNodeType: anchorNode.getType(),
      anchorOffset: selection.anchor.offset,
      anchorType: selection.anchor.type,
      parentType: anchorNode.getParent()?.getType(),
    };
  });
}

describe('CommonPlugin quote Shift+Enter exit', () => {
  it('keeps the first Shift+Enter as a soft line break inside an interactive quote', () => {
    const kernel = createKernel();
    const editor = insertInteractiveQuote(kernel);

    expect(dispatchLineBreak(editor)).toBe(true);

    const children = getRootChildren(kernel);
    expect(children).toHaveLength(1);
    expect(children[0].type).toBe('quote');
    expect(children[0].children.map((child: any) => child.type)).toEqual(['text', 'linebreak']);
  });

  it('exits an interactive quote when Shift+Enter is pressed on the empty trailing soft-break line', () => {
    const kernel = createKernel();
    const editor = insertInteractiveQuote(kernel);

    dispatchLineBreak(editor);
    dispatchLineBreak(editor);

    const children = getRootChildren(kernel);
    expect(children.map((child: any) => child.type)).toEqual(['quote', 'paragraph']);
    expect(children[0].children.map((child: any) => child.type)).toEqual(['text']);
    expect(children[1].children).toEqual([]);
    expect(getSelectionShape(editor)).toMatchObject({
      anchorNodeType: 'paragraph',
      anchorOffset: 0,
      anchorType: 'element',
      parentType: 'root',
    });
    expect(kernel.getDocument('markdown')).toBe('> quoted text\n');
  });

  it('does not exit a non-empty quote after only one Shift+Enter', () => {
    const kernel = createKernel();
    const editor = insertInteractiveQuote(kernel, 'multi line quote');

    dispatchLineBreak(editor);

    const children = getRootChildren(kernel);
    expect(children).toHaveLength(1);
    expect(children[0].type).toBe('quote');
    expect(getSelectionShape(editor)).toMatchObject({
      anchorNodeType: 'quote',
      parentType: 'root',
    });
  });

  it('keeps Shift+Enter inside the quote when the trailing line has content', () => {
    const kernel = createKernel();
    const editor = insertInteractiveQuote(kernel);

    dispatchLineBreak(editor);
    editor.update(
      () => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) {
          throw new Error('Expected range selection');
        }
        selection.insertText('second line');
      },
      { discrete: true },
    );
    dispatchLineBreak(editor);

    const children = getRootChildren(kernel);
    expect(children).toHaveLength(1);
    expect(children[0].type).toBe('quote');
    expect(children[0].children.map((child: any) => child.type)).toEqual([
      'text',
      'linebreak',
      'text',
      'linebreak',
    ]);
  });

  it('preserves existing soft-break lines and markdown when exiting after quoted content', () => {
    const kernel = createKernel();
    const editor = insertInteractiveQuote(kernel, 'first line');

    dispatchLineBreak(editor);
    editor.update(
      () => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) {
          throw new Error('Expected range selection');
        }
        selection.insertText('second line');
      },
      { discrete: true },
    );
    dispatchLineBreak(editor);
    dispatchLineBreak(editor);

    const children = getRootChildren(kernel);
    expect(children.map((child: any) => child.type)).toEqual(['quote', 'paragraph']);
    expect(children[0].children.map((child: any) => child.type)).toEqual([
      'text',
      'linebreak',
      'text',
    ]);
    expect(kernel.getDocument('markdown')).toBe('> first line\n> second line\n');
  });

  it('exits a markdown-imported quote whose content is wrapped in a paragraph', () => {
    const kernel = createKernel();
    kernel.setDocument('markdown', '> quoted text');
    const editor = getLexicalEditor(kernel);

    editor.update(
      () => {
        const quote = $getRoot().getFirstChild();
        if (!$isQuoteNode(quote)) {
          throw new Error('Expected markdown to create a quote');
        }
        const text = quote.getLastDescendant();
        if (!$isTextNode(text)) {
          throw new Error('Expected quote to end with text');
        }
        text.selectEnd();
      },
      { discrete: true },
    );

    dispatchLineBreak(editor);
    dispatchLineBreak(editor);

    const children = getRootChildren(kernel);
    expect(children.map((child: any) => child.type)).toEqual(['quote', 'paragraph']);
    expect(children[0].children).toHaveLength(1);
    expect(children[0].children[0].type).toBe('paragraph');
    expect(children[0].children[0].children.map((child: any) => child.type)).toEqual(['text']);
    expect(getSelectionShape(editor)).toMatchObject({
      anchorNodeType: 'paragraph',
      parentType: 'root',
    });
    expect(kernel.getDocument('markdown')).toBe('> quoted text\n');
  });

  it('replaces an empty quote with the normal paragraph when exiting', () => {
    const kernel = createKernel();
    const editor = getLexicalEditor(kernel);

    editor.update(
      () => {
        const quote = $createQuoteNode();
        $getRoot().clear().append(quote);
        quote.select(0, 0);
      },
      { discrete: true },
    );

    dispatchLineBreak(editor);
    dispatchLineBreak(editor);

    const children = getRootChildren(kernel);
    expect(children.map((child: any) => child.type)).toEqual(['paragraph']);
    expect(children[0].children).toEqual([]);
    expect(getSelectionShape(editor)).toMatchObject({
      anchorNodeType: 'paragraph',
      parentType: 'root',
    });
  });

  it('exits only the innermost nested quote', () => {
    const kernel = createKernel();
    const editor = getLexicalEditor(kernel);

    editor.update(
      () => {
        const outerQuote = $createQuoteNode();
        const innerQuote = $createQuoteNode();
        const text = $createTextNode('nested quote');
        innerQuote.append(text);
        outerQuote.append(innerQuote);
        $getRoot().clear().append(outerQuote);
        text.selectEnd();
      },
      { discrete: true },
    );

    dispatchLineBreak(editor);
    dispatchLineBreak(editor);

    const children = getRootChildren(kernel);
    expect(children).toHaveLength(1);
    expect(children[0].type).toBe('quote');
    expect(children[0].children.map((child: any) => child.type)).toEqual(['quote', 'paragraph']);
    expect(children[0].children[0].children.map((child: any) => child.type)).toEqual(['text']);
    expect(getSelectionShape(editor)).toMatchObject({
      anchorNodeType: 'paragraph',
      parentType: 'quote',
    });
  });

  it('preserves the existing Shift+Enter to paragraph conversion outside quotes', () => {
    const kernel = createKernel([CommonPlugin]);
    const editor = getLexicalEditor(kernel);

    editor.update(
      () => {
        const paragraph = $createParagraphNode();
        const text = $createTextNode('plain text');
        paragraph.append(text);
        $getRoot().clear().append(paragraph);
        text.selectEnd();
      },
      { discrete: true },
    );

    dispatchLineBreak(editor);

    const children = getRootChildren(kernel);
    expect(children.map((child: any) => child.type)).toEqual(['paragraph', 'paragraph']);
    expect(children[0].children[0].text).toBe('plain text');
  });

  it('preserves soft line breaks inside table cells', () => {
    const kernel = createKernel([CommonPlugin, TablePlugin]);
    const editor = getLexicalEditor(kernel);

    editor.update(
      () => {
        const table = $createTableNodeWithDimensions(1, 1, false);
        $getRoot().clear().append(table);

        const row = table.getFirstChild();
        if (!$isTableRowNode(row)) {
          throw new Error('Expected table row');
        }
        const cell = row.getFirstChild();
        if (!$isTableCellNode(cell)) {
          throw new Error('Expected table cell');
        }
        const paragraph = cell.getFirstChild();
        if (!$isParagraphNode(paragraph)) {
          throw new Error('Expected table cell paragraph');
        }
        const text = $createTextNode('cell text');
        paragraph.clear().append(text);
        text.selectEnd();
      },
      { discrete: true },
    );

    dispatchLineBreak(editor);

    const children = getRootChildren(kernel);
    expect(children).toHaveLength(1);
    expect(children[0].type).toBe('table');
    const paragraph = children[0].children[0].children[0].children[0];
    expect(paragraph.type).toBe('paragraph');
    expect(paragraph.children.map((child: any) => child.type)).toEqual(['text', 'linebreak']);
  });
});
