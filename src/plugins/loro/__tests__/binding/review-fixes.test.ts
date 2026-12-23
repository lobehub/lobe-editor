import {
  $createTextNode,
  $getRoot,
  $isTextNode,
  type ElementNode,
  type LexicalNode,
} from 'lexical';
import { describe, expect, it } from 'vitest';

import { $reconcileRoot, editAtVersion } from '../../binding';
import { createEditor, createPeer, parseMarkdown, type Peer, rootJSON, sync } from '../helpers';

const parse = (markdown: string) => parseMarkdown(markdown) as never;

function load(peer: Peer, markdown: string): void {
  peer.editor.update(() => $reconcileRoot(parseMarkdown(markdown).root as never), {
    discrete: true,
  });
}

function blockTexts(peer: Peer): string[] {
  return peer.editor.getEditorState().read(() =>
    $getRoot()
      .getChildren()
      .map((node) => node.getTextContent()),
  );
}

function $lastText(node: LexicalNode): ReturnType<typeof $createTextNode> {
  if ($isTextNode(node)) return node;
  const last = (node as ElementNode).getLastChild();
  if (!last) throw new Error('no text');
  return $lastText(last);
}

describe('agent edits keep concurrent human text inside blocks they restructure', () => {
  it('keeps text typed into list items when the agent edits another block', () => {
    const base = '- A\n- B\n- C\n\nx';
    const server = createPeer(1);
    load(server, base);
    const frontiers = server.doc.frontiers();
    const human = createPeer(2, server);
    human.editor.update(
      () => {
        const list = $getRoot().getFirstChild() as ElementNode;
        for (const item of list.getChildren()) {
          const text = $lastText(item);
          text.setTextContent(`${text.getTextContent()} typed`);
        }
      },
      { discrete: true },
    );
    sync(server, human);
    server.binding.import(
      editAtVersion(server.doc, frontiers, createEditor, parse('- A\n- B\n- C\n\ny')),
    );
    sync(server, human);
    expect(blockTexts(server)).toEqual(['A typed\n\nB typed\n\nC typed', 'y']);
    expect(rootJSON(human)).toEqual(rootJSON(server));
  });

  it('keeps a run the human added to a heading whose level the agent changed', () => {
    const server = createPeer(1);
    load(server, '## Title');
    const frontiers = server.doc.frontiers();
    const human = createPeer(2, server);
    human.editor.update(
      () => {
        const heading = $getRoot().getFirstChild() as ElementNode;
        heading.append($createTextNode(' and more').toggleFormat('bold'));
      },
      { discrete: true },
    );
    sync(server, human);
    server.binding.import(editAtVersion(server.doc, frontiers, createEditor, parse('### Title')));
    sync(server, human);
    expect(blockTexts(server)).toEqual(['Title and more']);
    expect(JSON.stringify(rootJSON(server))).toContain('"tag":"h3"');
    expect(rootJSON(human)).toEqual(rootJSON(server));
  });

  it('re-applying an unchanged document produces no ops', () => {
    const body = '## T\n\n- A\n- B\n\nx';
    const server = createPeer(1);
    load(server, body);
    const before = server.doc.oplogVersion();
    load(server, body);
    expect(server.doc.oplogVersion().toJSON()).toEqual(before.toJSON());
  });
});

describe('remote updates keep keys of untouched blocks', () => {
  it('does not recreate existing element or decorator nodes on pull', () => {
    const a = createPeer(1);
    load(a, 'one\n\n```mermaid\ngraph LR\n A --> B\n```\n\ntwo');
    const b = createPeer(2, a);
    const keysBefore = b.editor.getEditorState().read(() =>
      $getRoot()
        .getChildren()
        .map((node) => node.getKey()),
    );
    a.editor.update(
      () => {
        const last = $getRoot().getLastChild() as ElementNode;
        $lastText(last).setTextContent('two!');
      },
      { discrete: true },
    );
    sync(a, b);
    const keysAfter = b.editor.getEditorState().read(() =>
      $getRoot()
        .getChildren()
        .map((node) => node.getKey()),
    );
    expect(keysAfter).toEqual(keysBefore);
  });
});
