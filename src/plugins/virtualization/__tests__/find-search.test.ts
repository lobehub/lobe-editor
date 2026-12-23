import { $createLinkNode, LinkNode } from '@lexical/link';
import { $createListItemNode, $createListNode, ListItemNode, ListNode } from '@lexical/list';
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
  TableCellNode,
  TableNode,
  TableRowNode,
} from '@lexical/table';
import {
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isTextNode,
  createEditor,
  type LexicalEditor,
  type LexicalNode,
  type TextNode,
} from 'lexical';
import { describe, expect, it } from 'vitest';

import { $setNodeId } from '@/plugins/common/node/node-id';

import { FindIndex, MatchCache } from '../find/search';

function newEditor() {
  return createEditor({
    namespace: 'document-find-headless',
    nodes: [LinkNode, ListNode, ListItemNode, TableNode, TableRowNode, TableCellNode],
    onError: (error) => {
      throw error;
    },
  });
}
const block = <T extends LexicalNode>(id: string, node: T): T => {
  $setNodeId(node, id);
  return node;
};
const paragraph = (...children: LexicalNode[]) => $createParagraphNode().append(...children);
const text = (value: string, format?: 'bold' | 'code' | 'italic'): TextNode => {
  const node = $createTextNode(value);
  if (format) node.toggleFormat(format);
  return node;
};
function fill(editor: LexicalEditor, build: () => LexicalNode[]) {
  editor.update(
    () =>
      $getRoot()
        .clear()
        .append(...build()),
    { discrete: true },
  );
}
function count(editor: LexicalEditor, query: string) {
  const index = new FindIndex(editor);
  return new MatchCache().find(index.blocks, query);
}

describe('find over the document editor state', () => {
  it('counts a match split over bold, italic, inline code and a link once, whatever its case', () => {
    const editor = newEditor();
    fill(editor, () => [
      block(
        'a',
        paragraph(
          text('find the Nee'),
          text('dl', 'bold'),
          $createLinkNode('https://example.com/').append(text('e', 'italic')),
          text(' and '),
          text('NEEDLE', 'code'),
        ),
      ),
    ]);
    const matches = count(editor, 'needle');
    expect(matches).toHaveLength(2);
    expect(matches[0]).toMatchObject({ blockId: 'a', end: 15, start: 9 });
  });

  it('searches list items and table cells, never running from one line into the next', () => {
    const editor = newEditor();
    fill(editor, () => [
      block(
        'list',
        $createListNode('bullet').append(
          $createListItemNode().append(text('alpha one')),
          $createListItemNode().append(
            text('two '),
            $createListNode('bullet').append($createListItemNode().append(text('alpha nested'))),
          ),
        ),
      ),
      block(
        'table',
        $createTableNode().append(
          $createTableRowNode().append(
            $createTableCellNode().append(paragraph(text('cell alpha'))),
            $createTableCellNode().append(paragraph(text('one'))),
          ),
        ),
      ),
      block('lines', paragraph(text('alpha'), $createLineBreakNode(), text('one'))),
    ]);
    expect(count(editor, 'alpha')).toHaveLength(4);
    expect(count(editor, 'alpha one')).toHaveLength(1);
    expect(count(editor, 'one two')).toHaveLength(0);
    expect(count(editor, 'alphaone')).toHaveLength(0);
    expect(count(editor, 'onetwo')).toHaveLength(0);
  });

  it('addresses blocks by nodeId and falls back to the node key for a block without one', () => {
    const editor = newEditor();
    fill(editor, () => [block('a', paragraph(text('x'))), paragraph(text('y'))]);
    const index = new FindIndex(editor);
    const key = editor.read(() => $getRoot().getLastChild()!.getKey());
    expect(index.blocks.map((item) => item.id)).toEqual(['a', key]);
  });

  it('reads again only the blocks an update dirtied, and everything after a whole new state', () => {
    const editor = newEditor();
    fill(editor, () => [
      block('a', paragraph(text('needle'))),
      block('b', paragraph(text('hay'))),
      block('c', paragraph(text('hay needle'))),
    ]);
    const earlier = editor.getEditorState();
    const index = new FindIndex(editor);
    const cache = new MatchCache();
    let changes = 0;
    const stop = index.watch(() => changes++);
    const total = () => {
      index.refresh();
      return cache.find(index.blocks, 'needle').length;
    };
    expect(total()).toBe(2);
    const untouched = index.blocks[0];

    editor.update(
      () => {
        const b = $getRoot().getChildAtIndex(1);
        const words = $isElementNode(b) ? b.getFirstChild() : null;
        if (!$isTextNode(words)) throw new Error('block b holds one text node');
        words.setTextContent('hay needle needle');
      },
      { discrete: true },
    );
    expect(total()).toBe(4);
    expect(index.blocks[0]).toBe(untouched);

    editor.update(
      () => {
        $getRoot().getFirstChildOrThrow().remove();
        $getRoot().append(block('d', paragraph(text('last needle'))));
      },
      { discrete: true },
    );
    expect(total()).toBe(4);

    editor.setEditorState(earlier);
    expect(total()).toBe(2);
    expect(changes).toBe(3);
    stop();
  });

  it('escapes regular expression characters in the query', () => {
    const editor = newEditor();
    fill(editor, () => [block('a', paragraph(text('a+b (c) a.b')))]);
    expect(count(editor, 'a+b')).toHaveLength(1);
    expect(count(editor, '(c)')).toHaveLength(1);
    expect(count(editor, 'a.b')).toHaveLength(1);
  });
});
