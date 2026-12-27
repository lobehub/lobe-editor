import { $getRoot, type NodeKey } from 'lexical';
import { describe, expect, it } from 'vitest';

import { $getNodeId } from '@/plugins/common/node/node-id';

import { $reconcileRoot } from '../../binding';
import { createPeer, parseMarkdown, type Peer, rootJSON, sync } from '../helpers';

function load(peer: Peer, markdown: string, ids: Array<string | undefined> = []): void {
  peer.editor.update(() => $reconcileRoot(parseMarkdown(markdown, ids).root as never), {
    discrete: true,
  });
}

function blocks(peer: Peer): Array<{ id?: string; key: NodeKey; text: string }> {
  return peer.editor.getEditorState().read(() =>
    $getRoot()
      .getChildren()
      .map((node) => ({ id: $getNodeId(node), key: node.getKey(), text: node.getTextContent() })),
  );
}

describe('lobe-editor node ids ($.properties.nodeId)', () => {
  it('pairs blocks by nodeId when the target reorders and edits them', () => {
    const peer = createPeer(1);
    load(peer, 'one\n\ntwo', ['a', 'b']);
    const [a, b] = blocks(peer);
    load(peer, 'two, edited\n\none', ['b', 'a']);
    const after = blocks(peer);
    expect(after.map((block) => block.text)).toEqual(['two, edited', 'one']);
    expect(after.map((block) => block.id)).toEqual(['b', 'a']);
    expect(after[0].key).toBe(b.key);
    expect(after[1].key).toBe(a.key);
  });

  it('keeps every block id when an id-less target edits one block', () => {
    const peer = createPeer(1);
    load(peer, 'one\n\ntwo\n\nthree', ['a', 'b', 'c']);
    load(peer, 'one\n\ntwo, edited\n\nthree');
    expect(blocks(peer).map((block) => block.id)).toEqual(['a', 'b', 'c']);
    const before = peer.doc.oplogVersion();
    load(peer, 'one\n\ntwo, edited\n\nthree');
    expect(peer.doc.oplogVersion().toJSON()).toEqual(before.toJSON());
  });

  it('gives a second peer the same node ids as the peer that wrote them', () => {
    const a = createPeer(1);
    load(a, '# Title\n\n- one\n- two\n\nbody');
    const b = createPeer(2, a);
    expect(rootJSON(b)).toEqual(rootJSON(a));
    a.editor.update(() => $getRoot().getLastChild()!.remove(), { discrete: true });
    sync(a, b);
    expect(blocks(b).map((block) => block.id)).toEqual(blocks(a).map((block) => block.id));
  });
});
