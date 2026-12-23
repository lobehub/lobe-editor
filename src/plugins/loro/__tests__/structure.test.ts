import { $isListItemNode, $isListNode } from '@lexical/list';
import { $createHeadingNode } from '@lexical/rich-text';
import { $setBlocksType } from '@lexical/selection';
import { $isTableCellNode, $isTableNode } from '@lexical/table';
import {
  $getRoot,
  $getSelection,
  $isElementNode,
  $isTextNode,
  type ElementNode,
  INDENT_CONTENT_COMMAND,
  type LexicalNode,
  OUTDENT_CONTENT_COMMAND,
  REDO_COMMAND,
  type TextNode,
  UNDO_COMMAND,
} from 'lexical';
import { describe, expect, it } from 'vitest';

import { joiner, type Member, member, write } from './members';
import { MemoryRoom } from './room';

// Structural and element-property changes made while the peer is connected: each must
// reach the peer, survive the peer's next structural edit, and undo cleanly.

function seeded(markdown: string) {
  const room = new MemoryRoom();
  const a = member(room, 1);
  a.headless.hydrateMarkdown(markdown);
  const b = member(room, 2);
  b.provider.connect();
  return { a, b, room };
}

/** A, B and someone joining now hold the same document, which reads as `markdown`. */
function expectConverged(room: MemoryRoom, a: Member, b: Member, markdown?: string) {
  const late = joiner(room);
  if (markdown !== undefined) expect(a.markdown()).toBe(markdown);
  expect(b.markdown()).toBe(a.markdown());
  expect(late.markdown()).toBe(a.markdown());
  expect(b.json()).toEqual(a.json());
  expect(late.json()).toEqual(a.json());
}

const $list = () => $getRoot().getFirstChild() as ElementNode;
const $item = (index: number) => $list().getChildAtIndex(index) as ElementNode;
function $textIn(node: LexicalNode | null): TextNode {
  while (node && $isElementNode(node)) node = node.getFirstChild();
  if (!$isTextNode(node)) throw new Error('no text');
  return node;
}

const indent = (peer: Member, index: number) =>
  write(peer, () => ($item(index) as unknown as { setIndent: (n: number) => void }).setIndent(1));

describe('Loro: list structure with the peer connected', () => {
  it('shows an indent to a connected peer', () => {
    const { a, b, room } = seeded('- one\n- two\n- three');
    indent(a, 1);
    expectConverged(room, a, b, '- one\n  - two\n\n- three\n');
  });

  it('shows an indent made with INDENT_CONTENT_COMMAND', () => {
    const { a, b, room } = seeded('- one\n- two\n- three');
    write(a, () => $textIn($item(1)).select(1, 1));
    a.editor.dispatchCommand(INDENT_CONTENT_COMMAND, undefined);
    expectConverged(room, a, b, '- one\n  - two\n\n- three\n');
  });

  it('keeps an indent when the peer then indents another item', () => {
    const { a, b, room } = seeded('- one\n- two\n- three\n- four');
    indent(a, 1);
    write(b, () => {
      const items = $list().getChildren().filter($isListItemNode);
      const four = items.find((item) => item.getTextContent() === 'four')!;
      four.setIndent(1);
    });
    expectConverged(room, a, b, '- one\n  - two\n\n- three\n  - four\n');
  });

  it('shows an outdent to a connected peer', () => {
    const { a, b, room } = seeded('- one\n  - two\n- three');
    write(a, () => {
      const nested = $list()
        .getChildren()
        .flatMap((item) => (item as ElementNode).getChildren())
        .find($isListNode)!;
      $textIn(nested).select(1, 1);
    });
    a.editor.dispatchCommand(OUTDENT_CONTENT_COMMAND, undefined);
    expectConverged(room, a, b, '- one\n- two\n- three\n');
  });

  it('undoes and redoes an indent for everyone', () => {
    const { a, b, room } = seeded('- one\n- two');
    indent(a, 1);
    a.editor.dispatchCommand(UNDO_COMMAND, undefined);
    expectConverged(room, a, b, '- one\n- two\n');
    a.editor.dispatchCommand(REDO_COMMAND, undefined);
    expectConverged(room, a, b, '- one\n  - two\n');
  });

  it('merges an indent with the peer editing the same item offline', () => {
    const { a, b, room } = seeded('- one\n- two\n- three');
    b.provider.disconnect();
    indent(a, 1);
    write(b, () => $textIn($item(1)).setTextContent('two edited'));
    b.provider.connect();
    expectConverged(room, a, b, '- one\n  - two edited\n\n- three\n');
  });
});

describe('Loro: element properties with the peer connected', () => {
  /** A changes something, B sees it; B's later structural edit in the same parent keeps it. */
  function roundTrip(
    markdown: string,
    change: (a: Member) => void,
    check: () => boolean,
    prepare?: (a: Member) => void,
  ) {
    const { a, b, room } = seeded(markdown);
    prepare?.(a);
    change(a);
    expectConverged(room, a, b);
    expect(b.editor.getEditorState().read(check)).toBe(true);
    // B then restructures the document; A's change must survive it.
    write(b, () => {
      const last = $getRoot().getLastChild() as ElementNode;
      last.insertAfter($createHeadingNode('h3').append());
    });
    expectConverged(room, a, b);
    expect(a.editor.getEditorState().read(check)).toBe(true);
    return { a, b, room };
  }

  it('syncs paragraph alignment, indent and direction', () => {
    roundTrip(
      'para\n\nend',
      (a) =>
        write(a, () => {
          const paragraph = $getRoot().getFirstChild() as ElementNode;
          paragraph.setFormat('center');
          paragraph.setIndent(2);
          paragraph.setDirection('rtl');
        }),
      () => {
        const paragraph = $getRoot().getFirstChild() as ElementNode;
        return (
          paragraph.getFormatType() === 'center' &&
          paragraph.getIndent() === 2 &&
          paragraph.getDirection() === 'rtl'
        );
      },
    );
  });

  it('syncs a checklist toggle and a list type change', () => {
    roundTrip(
      '- [ ] todo\n- [ ] other\n\nend',
      (a) =>
        write(a, () => {
          ($item(0) as unknown as { setChecked: (value: boolean) => void }).setChecked(true);
        }),
      () => ($item(0) as unknown as { getChecked: () => boolean }).getChecked() === true,
    );
    roundTrip(
      '- one\n- two\n\nend',
      (a) =>
        write(a, () =>
          ($list() as unknown as { setListType: (t: string) => void }).setListType('number'),
        ),
      () => ($list() as unknown as { getListType: () => string }).getListType() === 'number',
    );
  });

  it('syncs a heading level change', () => {
    roundTrip(
      '# Title\n\nend',
      (a) =>
        write(a, () => {
          $textIn($getRoot().getFirstChild()).select(0, 0);
          $setBlocksType($getSelection() as never, () => $createHeadingNode('h2'));
        }),
      () => ($getRoot().getFirstChild() as unknown as { getTag: () => string }).getTag() === 'h2',
    );
  });

  it('syncs table column widths', () => {
    roundTrip(
      '| a | b |\n| --- | --- |\n| 1 | 2 |\n\nend',
      (a) =>
        write(a, () => {
          const table = $getRoot().getChildren().find($isTableNode)!;
          table.setColWidths([120, 240]);
        }),
      () => {
        const table = $getRoot().getChildren().find($isTableNode)!;
        return JSON.stringify(table.getColWidths()) === '[120,240]';
      },
      // Markdown leaves cell text bare; a pulling peer's transform wraps it in a paragraph
      // and writes that back only on its next edit there (deferred normalization). Let the
      // seeder normalize first so the comparison is about the widths.
      (a) =>
        write(a, () => {
          const visit = (node: LexicalNode) => {
            if ($isTableCellNode(node)) node.markDirty();
            if ($isElementNode(node)) node.getChildren().forEach(visit);
          };
          visit($getRoot());
        }),
    );
  });

  it('syncs a collapsible being opened or closed', () => {
    const collapsible = () =>
      $getRoot()
        .getChildren()
        .find((node) => node.getType() === 'collapsible') as unknown as
        { isCollapsed: () => boolean; setCollapsed: (value: boolean) => void } | undefined;
    const { a } = roundTrip(
      '<details open>\n<summary>Title</summary>\n\nbody\n\n</details>\n\nend',
      (peer) => write(peer, () => collapsible()!.setCollapsed(true)),
      () => collapsible()?.isCollapsed() === true,
    );
    expect(a.editor.getEditorState().read(() => collapsible() !== undefined)).toBe(true);
  });
});
