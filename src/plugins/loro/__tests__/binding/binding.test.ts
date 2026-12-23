import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isElementNode,
  $isTextNode,
  type ElementNode,
  type LexicalNode,
  type TextNode,
} from 'lexical';
import { LoroDoc } from 'loro-crdt';
import { describe, expect, it } from 'vitest';

import { createLoroBinding } from '../../binding';
import { createEditor, createPeer, type Peer, rootJSON, sync } from '../helpers';

function write(peer: Peer, fn: () => void): void {
  peer.editor.update(fn, { discrete: true });
}

function seed(peer: Peer, lines: string[]): void {
  write(peer, () => {
    const root = $getRoot();
    root.clear();
    for (const line of lines) {
      root.append($createParagraphNode().append($createTextNode(line)));
    }
  });
}

function textAt(index: number): TextNode {
  const paragraph = $getRoot().getChildAtIndex(index);
  if (!$isElementNode(paragraph)) throw new Error(`no paragraph at ${index}`);
  const text = paragraph.getFirstChild();
  if (!$isTextNode(text)) throw new Error(`no text at ${index}`);
  return text;
}

function paragraphs(peer: Peer): string[] {
  return peer.editor.getEditorState().read(() =>
    $getRoot()
      .getChildren()
      .map((node: LexicalNode) => node.getTextContent()),
  );
}

describe('createLoroBinding', () => {
  it('builds a second peer from the first peer snapshot', () => {
    const a = createPeer(1);
    seed(a, ['hello', 'world']);
    const b = createPeer(2, a);
    expect(paragraphs(b)).toEqual(['hello', 'world']);
    expect(rootJSON(b)).toEqual(rootJSON(a));
  });

  it('merges concurrent edits in different paragraphs', () => {
    const a = createPeer(1);
    seed(a, ['one', 'two']);
    const b = createPeer(2, a);
    write(a, () => textAt(0).setTextContent('one!'));
    write(b, () => textAt(1).setTextContent('two?'));
    sync(a, b);
    expect(paragraphs(a)).toEqual(['one!', 'two?']);
    expect(rootJSON(b)).toEqual(rootJSON(a));
  });

  it('merges concurrent typing inside the same text node character by character', () => {
    const a = createPeer(1);
    seed(a, ['hello']);
    const b = createPeer(2, a);
    write(a, () => textAt(0).setTextContent('Xhello'));
    write(b, () => textAt(0).setTextContent('helloY'));
    sync(a, b);
    expect(paragraphs(a)).toEqual(['XhelloY']);
    expect(rootJSON(b)).toEqual(rootJSON(a));
  });

  it('syncs structural changes: insert, delete, move', () => {
    const a = createPeer(1);
    seed(a, ['a', 'b', 'c']);
    const b = createPeer(2, a);
    write(a, () => {
      const first = $getRoot().getFirstChild()!;
      $getRoot().getLastChild()!.insertAfter(first);
    });
    write(b, () => {
      $getRoot().getChildAtIndex(1)!.remove();
      $getRoot().append($createParagraphNode().append($createTextNode('d')));
    });
    sync(a, b);
    expect(rootJSON(b)).toEqual(rootJSON(a));
    expect(paragraphs(a).sort()).toEqual(['a', 'c', 'd']);
  });

  it('keeps a local move after syncing', () => {
    const a = createPeer(1);
    seed(a, ['a', 'b', 'c']);
    const b = createPeer(2, a);
    write(a, () => {
      $getRoot().getLastChild()!.insertAfter($getRoot().getFirstChild()!);
    });
    sync(a, b);
    expect(paragraphs(a)).toEqual(['b', 'c', 'a']);
    expect(paragraphs(b)).toEqual(['b', 'c', 'a']);
  });

  it('syncs format splits of a text node', () => {
    const a = createPeer(1);
    seed(a, ['hello world']);
    const b = createPeer(2, a);
    write(a, () => {
      const [, world] = textAt(0).splitText(6);
      world.toggleFormat('bold');
    });
    sync(a, b);
    expect(rootJSON(b)).toEqual(rootJSON(a));
    const formats = b.editor
      .getEditorState()
      .read(() =>
        ($getRoot().getFirstChild() as unknown as { getChildren: () => TextNode[] })
          .getChildren()
          .map((node) => [node.getTextContent(), node.getFormat()]),
      );
    expect(formats).toEqual([
      ['hello ', 0],
      ['world', 1],
    ]);
  });

  it('keeps the caret in place when a remote edit lands earlier in the same text node', () => {
    const a = createPeer(1);
    seed(a, ['hello']);
    const b = createPeer(2, a);
    write(b, () => textAt(0).select(5, 5));
    write(a, () => textAt(0).setTextContent('>> hello'));
    sync(a, b);
    const offset = b.editor.getEditorState().read(() => {
      const selection = b.editor.getEditorState()._selection as unknown as {
        anchor: { offset: number };
      };
      return selection.anchor.offset;
    });
    expect(offset).toBe(8);
  });

  it('keeps a pending commit message when no commitMessage option is set', () => {
    const a = createPeer(1);
    a.doc.setNextCommitMessage('marker');
    seed(a, ['x']);
    const messages = [...a.doc.getAllChanges().values()].flat().map((change) => change.message);
    expect(messages).toContain('marker');
  });

  it('preserves node state written by a peer and settles without further ops', () => {
    const a = createPeer(1);
    seed(a, ['x']);
    const b = createPeer(2, a);
    write(b, () => {
      $getRoot()
        .getFirstChild()!
        .updateFromJSON({ $: { blockId: 'blk1' } } as never);
    });
    sync(a, b);
    expect(rootJSON(a)).toEqual(rootJSON(b));
    expect(JSON.stringify(rootJSON(a))).toContain('blk1');
    const before = a.doc.oplogVersion();
    sync(a, b);
    expect(a.doc.export({ mode: 'update', from: before }).length).toBeLessThan(40);
    expect(a.doc.oplogVersion().toJSON()).toEqual(before.toJSON());
  });

  it('keeps the format an element derives from its text out of the shared document', () => {
    const a = createPeer(1);
    write(a, () => {
      $getRoot()
        .clear()
        .append($createParagraphNode().append($createTextNode('x').toggleFormat('bold')));
    });
    write(a, () => {
      ($getRoot().getFirstChild() as ElementNode).setTextStyle('color: red');
    });
    const paragraph = a.doc.getTree('lexical').toJSON()[0].children[0].meta;
    expect(paragraph).not.toHaveProperty('textFormat');
    expect(paragraph).not.toHaveProperty('textStyle');
  });

  it('reads options.commitMessage live on every commit when the caller mutates options', () => {
    const doc = new LoroDoc();
    doc.setPeerId(1);
    const editor = createEditor();
    const options: { commitMessage?: string } = { commitMessage: 'human' };
    const binding = createLoroBinding(editor, doc, options);

    editor.update(
      () => {
        $getRoot()
          .clear()
          .append($createParagraphNode().append($createTextNode('first')));
      },
      { discrete: true },
    );

    options.commitMessage = 'human:alice';
    editor.update(
      () => {
        $getRoot().append($createParagraphNode().append($createTextNode('second')));
      },
      { discrete: true },
    );

    const messages = [...doc.getAllChanges().values()].flat().map((c) => c.message);
    expect(messages).toContain('human');
    expect(messages).toContain('human:alice');
    binding.dispose();
  });
});
