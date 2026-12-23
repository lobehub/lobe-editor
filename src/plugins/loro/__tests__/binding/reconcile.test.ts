import { $getRoot, type ElementNode, type NodeKey } from 'lexical';
import { describe, expect, it } from 'vitest';

import { $reconcileRoot, editAtVersion } from '../../binding';
import {
  createEditor,
  createPeer,
  parseMarkdown,
  type Peer,
  rootJSON,
  sync,
  withoutNodeIds,
} from '../helpers';

// Blocks as Markdown, with the durable ids haklex wrote as `<p id>` stamped at $.properties.nodeId.
const parse = (blocks: Array<[id: string | undefined, markdown: string]>) =>
  parseMarkdown(
    blocks.map(([, markdown]) => markdown).join('\n\n'),
    blocks.map(([id]) => id),
  );

function load(peer: Peer, blocks: Array<[id: string | undefined, markdown: string]>): void {
  peer.editor.update(() => $reconcileRoot(parse(blocks).root as never), { discrete: true });
}

function keys(peer: Peer): NodeKey[] {
  return peer.editor.getEditorState().read(() =>
    $getRoot()
      .getChildren()
      .map((node) => node.getKey()),
  );
}

function texts(peer: Peer): string[] {
  return peer.editor.getEditorState().read(() =>
    $getRoot()
      .getChildren()
      .map((node) => node.getTextContent()),
  );
}

describe('$reconcileRoot', () => {
  it('produces the target state', () => {
    const peer = createPeer(1);
    load(peer, [
      ['a', 'one'],
      ['b', '## two'],
    ]);
    const expected = createPeer(2);
    expected.editor.setEditorState(
      expected.editor.parseEditorState(
        parse([
          ['a', 'one'],
          ['b', '## two'],
        ]) as never,
      ),
    );
    expected.editor.update(() => {}, { discrete: true });
    // Text runs carry ids each editor mints on its own; the blocks carry the target's.
    expect(withoutNodeIds(rootJSON(peer))).toEqual(withoutNodeIds(rootJSON(expected)));
    expect(JSON.stringify(rootJSON(peer))).toContain('"nodeId":"b"');
  });

  it('keeps node identity for unchanged and edited blocks', () => {
    const peer = createPeer(1);
    load(peer, [
      ['a', 'one'],
      ['b', 'two'],
      ['c', 'three'],
    ]);
    const before = keys(peer);
    load(peer, [
      ['a', 'one'],
      ['b', 'two, edited'],
      ['new', 'inserted'],
      ['c', 'three'],
    ]);
    const after = keys(peer);
    expect(texts(peer)).toEqual(['one', 'two, edited', 'inserted', 'three']);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toBe(before[1]);
    expect(after[3]).toBe(before[2]);
  });

  it('stores a new block id on a list whose items are renumbered in the same update', () => {
    const peer = createPeer(1);
    load(peer, [[undefined, '- one\n- two']]);
    load(peer, [['list', '- one\n- two']]);
    const reader = createPeer(2, peer);
    expect(rootJSON(reader)).toEqual(rootJSON(peer));
  });

  it('removes blocks missing from the target', () => {
    const peer = createPeer(1);
    load(peer, [
      ['a', 'one'],
      ['b', 'two'],
    ]);
    load(peer, [['b', 'two']]);
    expect(texts(peer)).toEqual(['two']);
  });
});

describe('editAtVersion', () => {
  it('merges an agent edit made on a stale base without reverting concurrent human text', () => {
    const server = createPeer(1);
    load(server, [
      ['a', 'alpha'],
      ['b', 'beta'],
    ]);
    const base = server.doc.frontiers();
    const human = createPeer(2, server);
    human.editor.update(
      () => {
        const first = $getRoot().getFirstChild() as ElementNode;
        (
          first.getFirstChild() as unknown as { setTextContent: (t: string) => void }
        ).setTextContent('alpha typed by human');
      },
      { discrete: true },
    );
    sync(server, human);

    const update = editAtVersion(
      server.doc,
      base,
      createEditor,
      parse([
        ['a', 'alpha'],
        ['b', 'beta rewritten by agent'],
        ['c', 'gamma'],
      ]) as never,
      'agent',
    );
    server.binding.import(update);
    sync(server, human);

    expect(texts(server)).toEqual(['alpha typed by human', 'beta rewritten by agent', 'gamma']);
    expect(rootJSON(human)).toEqual(rootJSON(server));
  });
});
