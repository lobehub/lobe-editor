import {
  $getRoot,
  $isElementNode,
  $isTextNode,
  $parseSerializedNode,
  CAN_UNDO_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  type ElementNode,
  type LexicalEditor,
  type LexicalNode,
  REDO_COMMAND,
  type TextNode,
  UNDO_COMMAND,
} from 'lexical';
import { createHeadlessEditor as createLexicalHeadlessEditor } from '@lexical/headless';
import { LoroDoc } from 'loro-crdt';
import { describe, expect, it } from 'vitest';

import { createHeadlessEditor, type HeadlessEditor } from '@/headless';
import { $getNodeId } from '@/plugins/common/node/node-id';

import { AGENT_WRITE_TAG, createLoroBinding, TREE_NAME } from '../binding';
import { LoroPlugin, type LoroPluginOptions } from '../plugin';
import { ILoroService, type LoroService } from '../service';
import { parseMarkdown, withoutNodeIds } from './helpers';
import { MemoryProvider, MemoryRoom } from './room';

interface Member {
  doc: LoroDoc;
  editor: LexicalEditor;
  headless: HeadlessEditor;
  json: () => any;
  markdown: () => string;
  provider: MemoryProvider;
  service: LoroService;
}

function member(
  room: MemoryRoom,
  peerId: number,
  options: Partial<LoroPluginOptions> = {},
): Member {
  const doc = new LoroDoc();
  doc.setPeerId(peerId);
  let provider: MemoryProvider | undefined;
  const headless = createHeadlessEditor({
    additionalPlugins: [
      [
        LoroPlugin,
        {
          doc,
          id: 'page',
          providerFactory: (_id: string, shared: LoroDoc) => (provider = room.provider(shared)),
          undo: { mergeInterval: 0 },
          ...options,
        },
      ],
    ],
  });
  return {
    doc,
    editor: headless.kernel.getLexicalEditor()!,
    headless,
    json: () => headless.kernel.getDocument('json') as any,
    markdown: () => headless.export().markdown,
    provider: provider!,
    service: headless.kernel.requireService(ILoroService)!,
  };
}

const write = (peer: Member, fn: () => void) => peer.editor.update(fn, { discrete: true });

function $text(index: number): TextNode {
  let node: LexicalNode | null = $getRoot().getChildAtIndex(index);
  while (node && $isElementNode(node)) node = node.getFirstChild();
  if (!$isTextNode(node)) throw new Error(`no text in block ${index}`);
  return node;
}

const blockIds = (peer: Member) =>
  peer.editor.getEditorState().read(() =>
    $getRoot()
      .getChildren()
      .map((node) => $getNodeId(node)),
  );

const treeIds = (peer: Member) =>
  peer.editor.getEditorState().read(() =>
    $getRoot()
      .getChildren()
      .map((node) => peer.service.getTreeId(node.getKey())),
  );

/** A seeded room: `a` loaded the page from storage and bootstrapped it, `b` joined. */
function seededRoom(markdown: string) {
  const room = new MemoryRoom();
  const a = member(room, 1);
  a.headless.hydrateMarkdown(markdown);
  const b = member(room, 2);
  b.provider.connect();
  return { a, b, room };
}

describe('LoroPlugin', () => {
  it('bootstraps an empty room from the loaded document, then a joiner reads it', () => {
    const { a, b, room } = seededRoom('# Title\n\nfirst\n\nsecond');
    expect(a.markdown()).toBe('# Title\n\nfirst\n\nsecond\n');
    expect(b.markdown()).toBe(a.markdown());
    expect(room.doc.getTree(TREE_NAME).roots()).toHaveLength(1);
    expect(b.json()).toEqual(a.json());
  });

  it('converges two editors that edit at the same time', () => {
    const { a, b } = seededRoom('one\n\ntwo');
    b.provider.disconnect();
    write(a, () => $text(0).setTextContent('one!'));
    write(b, () => $text(1).setTextContent('two?'));
    b.provider.connect();
    expect(a.markdown()).toBe('one!\n\ntwo?\n');
    expect(b.json()).toEqual(a.json());
  });

  it('replaces local content with the room on join', () => {
    const { a, room } = seededRoom('from the room');
    const c = member(room, 3);
    c.headless.hydrateMarkdown('stale copy from storage');
    expect(c.markdown()).toBe('from the room\n');
    expect(c.json()).toEqual(a.json());
  });

  it('reconciles a setDocument after sync into the room, keeping unchanged blocks', () => {
    const { a, b } = seededRoom('keep\n\nchange me\n\nkeep too');
    const before = treeIds(b);
    const next = structuredClone(a.json());
    next.root.children[1].children[0].text = 'changed';
    a.headless.hydrateEditorData(next, { keepId: true });
    expect(b.markdown()).toBe('keep\n\nchanged\n\nkeep too\n');
    const after = treeIds(b);
    expect(after[0]).toBe(before[0]);
    expect(after[2]).toBe(before[2]);
    expect(blockIds(b)).toEqual(blockIds(a));
  });

  it('reconciles a Markdown setDocument after sync without minting new blocks', () => {
    const { a, b } = seededRoom('keep\n\nchange me\n\nkeep too');
    const before = treeIds(b);
    const ids = blockIds(b);
    // One more block than before: the editor's root changes size, which the binding
    // would otherwise write as all-new blocks.
    a.headless.hydrateMarkdown('keep\n\nchanged\n\nadded\n\nkeep too');
    expect(b.markdown()).toBe('keep\n\nchanged\n\nadded\n\nkeep too\n');
    const after = treeIds(b);
    expect([after[0], after[3]]).toEqual([before[0], before[2]]);
    expect([blockIds(b)[0], blockIds(b)[3]]).toEqual([ids[0], ids[2]]);
  });

  it('undoes only its own edits and redoes them', () => {
    const { a, b } = seededRoom('mine\n\ntheirs');
    write(a, () => $text(0).setTextContent('mine, edited'));
    write(b, () => $text(1).setTextContent('theirs, edited'));
    a.editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(a.markdown()).toBe('mine\n\ntheirs, edited\n');
    expect(b.markdown()).toBe(a.markdown());
    a.editor.dispatchCommand(REDO_COMMAND, undefined);
    expect(b.markdown()).toBe('mine, edited\n\ntheirs, edited\n');
  });

  it('does not offer the bootstrap or the join as an undo step', () => {
    const room = new MemoryRoom();
    const a = member(room, 1);
    const canUndo: boolean[] = [];
    a.editor.registerCommand(
      CAN_UNDO_COMMAND,
      (value) => {
        canUndo.push(value);
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
    a.headless.hydrateMarkdown('seeded');
    a.editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(a.markdown()).toBe('seeded\n');
    expect(a.service.getState()?.undoManager?.canUndo()).toBe(false);
    write(a, () => $text(0).setTextContent('seeded!'));
    expect(canUndo.at(-1)).toBe(true);
  });

  it('applies an external snapshot once and keeps node ids of unchanged blocks', () => {
    const { a, b } = seededRoom('alpha\n\nbeta');
    const ids = blockIds(a);
    const snapshot = withoutNodeIds(a.json());
    snapshot.root.children[1].children[0].text = 'beta from the server';
    expect(a.service.applyExternalEditorData(snapshot)).toBe(true);
    expect(b.markdown()).toBe('alpha\n\nbeta from the server\n');
    expect(blockIds(a)[0]).toBe(ids[0]);
    expect(blockIds(b)).toEqual(blockIds(a));
    expect(a.service.applyExternalEditorData(snapshot)).toBe(false);
    expect(b.service.applyExternalEditorData(snapshot)).toBe(false);
  });

  it('syncs the title map and reports only remote titles', () => {
    const { a, b } = seededRoom('body');
    const seenByA: string[] = [];
    const seenByB: string[] = [];
    a.service.subscribeTitle((title) => seenByA.push(title));
    b.service.subscribeTitle((title) => seenByB.push(title));
    a.service.setTitle('Plan');
    expect(b.service.getTitle()).toBe('Plan');
    expect(seenByB).toEqual(['Plan']);
    expect(seenByA).toEqual([]);
  });

  it('keeps node ids identical on every peer and repairs a shared duplicate the same way', () => {
    const { a, b } = seededRoom('one\n\ntwo');
    expect(blockIds(b)).toEqual(blockIds(a));
    // Both peers paste, concurrently, a block that keeps the first block's id.
    b.provider.disconnect();
    const sharedId = blockIds(a)[0]!;
    const stamp = (peer: Member, text: string) =>
      write(peer, () => {
        const paragraph = parseMarkdown(text, [sharedId]).root.children[0];
        $getRoot().append($parseSerializedNode(paragraph as never));
      });
    stamp(a, 'pasted by a');
    stamp(b, 'pasted by b');
    b.provider.connect();
    const idsA = blockIds(a);
    const idsB = blockIds(b);
    expect(idsB).toEqual(idsA);
    expect(new Set(idsA).size).toBe(idsA.length);
    expect(b.json()).toEqual(a.json());
  });

  it('settles ids a writer without the node-id transform left missing or shared', () => {
    const { a, b, room } = seededRoom('first');
    // A plain Lexical editor on the room, as a script or an older client would be.
    const rawDoc = LoroDoc.fromSnapshot(room.doc.export({ mode: 'snapshot' }));
    rawDoc.setPeerId(42);
    const raw = createLexicalHeadlessEditor({
      onError: (error) => {
        throw error;
      },
    });
    createLoroBinding(raw, rawDoc);
    raw.update(
      () => {
        const paragraph = (text: string, nodeId?: string) =>
          $parseSerializedNode({
            ...(nodeId ? { $: { properties: { nodeId } } } : {}),
            children: [
              { detail: 0, format: 0, mode: 'normal', style: '', text, type: 'text', version: 1 },
            ],
            direction: null,
            format: '',
            indent: 0,
            type: 'paragraph',
            version: 1,
          } as never);
        $getRoot().append(
          paragraph('no id'),
          paragraph('dup one', 'dup'),
          paragraph('dup two', 'dup'),
        );
      },
      { discrete: true },
    );
    const update = rawDoc.export({ from: room.doc.oplogVersion(), mode: 'update' });
    room.doc.import(update);
    a.provider.emit('update', update);
    b.provider.emit('update', update);
    const idsA = blockIds(a);
    expect(idsA).toHaveLength(4);
    expect(idsA.every(Boolean)).toBe(true);
    expect(new Set(idsA).size).toBe(4);
    expect(blockIds(b)).toEqual(idsA);
    // The repair is in the room too, written the same by both peers.
    const c = member(room, 3);
    c.provider.connect();
    expect(blockIds(c)).toEqual(idsA);
  });

  it('edits nested lists, tables and code blocks without diverging', () => {
    const { a, b } = seededRoom(
      '- one\n  - nested\n- two\n\n| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n\n```ts\nconst x = 1\n```',
    );
    b.provider.disconnect();
    write(a, () => $text(0).setTextContent('one, edited'));
    write(b, () => {
      let cell: LexicalNode | null = $getRoot().getChildAtIndex(1);
      while (cell && $isElementNode(cell) && cell.getType() !== 'tablecell') {
        cell = cell.getLastChild();
      }
      const text = (cell as ElementNode).getFirstDescendant();
      if ($isTextNode(text)) text.setTextContent('c2, edited');
      const code = $getRoot().getChildAtIndex(2) as unknown as { setCode: (code: string) => void };
      code.setCode('const x = 2');
    });
    b.provider.connect();
    const markdown = a.markdown();
    expect(markdown).toContain('one, edited');
    expect(markdown).toContain('  - nested');
    expect(markdown).toContain('c2, edited');
    expect(markdown).toContain('const x = 2');
    expect(b.json()).toEqual(a.json());
  });

  it('tags a fresh agent change pulled from the room', () => {
    const { a, b } = seededRoom('body');
    const tags: string[][] = [];
    b.editor.registerUpdateListener(({ tags: updateTags }) => tags.push([...updateTags]));
    // The agent edits a fork of the room on the server, as lobe-chat's page agent does.
    const agentDoc = LoroDoc.fromSnapshot(b.doc.export({ mode: 'snapshot' }));
    agentDoc.setPeerId(7);
    agentDoc.setRecordTimestamp(true);
    const agent = createHeadlessEditor({
      additionalPlugins: [
        [LoroPlugin, { commitMessage: 'agent: add a line', doc: agentDoc, id: 'page' }],
      ],
    });
    agent.kernel
      .getLexicalEditor()!
      .update(() => $text(0).setTextContent('body from the agent'), { discrete: true });
    b.provider.emit('update', agentDoc.export({ from: b.doc.oplogVersion(), mode: 'update' }));
    expect(b.markdown()).toBe('body from the agent\n');
    expect(tags.some((t) => t.includes(AGENT_WRITE_TAG))).toBe(true);
  });

  it('relays presence through the EphemeralStore and drops it on teardown', () => {
    const { a, b } = seededRoom('body');
    a.service.getState()!.awareness.setLocalState({
      anchorPos: null,
      awarenessData: { userId: 'u1' },
      color: '#f00',
      focusPos: null,
      focusing: true,
      name: 'Ada',
    });
    const users = b.service.getAwarenessUsers();
    expect(users.map((user) => user.state.name)).toContain('Ada');
    expect(users.find((user) => user.state.name === 'Ada')?.clientId).toBe(a.doc.peerIdStr);
    a.headless.destroy();
    expect(b.service.getAwarenessUsers().map((user) => user.state.name)).not.toContain('Ada');
  });
});

describe('LoroPlugin headless (server fork)', () => {
  it('reads a room snapshot, edits it and exports only the new ops', () => {
    const { a, room } = seededRoom('# Title\n\nbody');
    const doc = new LoroDoc();
    doc.import(room.doc.export({ mode: 'snapshot' }));
    const base = doc.oplogVersion();
    const fork = createHeadlessEditor({ additionalPlugins: [[LoroPlugin, { doc, id: 'page' }]] });
    expect(fork.export().markdown).toBe('# Title\n\nbody\n');
    fork.kernel.getLexicalEditor()!.update(() => $text(1).setTextContent('body, by the server'), {
      discrete: true,
    });
    const update = doc.export({ from: base, mode: 'update' });
    a.provider.emit('update', update);
    expect(a.markdown()).toBe('# Title\n\nbody, by the server\n');
    fork.destroy();
  });

  it('seeds an empty doc from hydrated editor data', () => {
    const doc = new LoroDoc();
    const seed = createHeadlessEditor({ additionalPlugins: [[LoroPlugin, { doc, id: 'page' }]] });
    seed.hydrateEditorData(parseMarkdown('seeded on the server') as never, { keepId: true });
    const reader = createHeadlessEditor({
      additionalPlugins: [
        [LoroPlugin, { doc: LoroDoc.fromSnapshot(doc.export({ mode: 'snapshot' })), id: 'page' }],
      ],
    });
    expect(reader.export().markdown).toBe('seeded on the server\n');
  });
});
