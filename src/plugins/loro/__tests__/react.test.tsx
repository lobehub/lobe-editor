import {
  $getRoot,
  $isElementNode,
  $isTextNode,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import { LoroDoc } from 'loro-crdt';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { CodemirrorPlugin } from '@/plugins/codemirror-block/plugin';
import { ICodemirrorEditLockService } from '@/plugins/codemirror-block/service';
import { ReactEditorContent, ReactPlainText } from '@/plugins/common/react';
import type { IEditor } from '@/types';

import { decodePosition } from '../plugin/utils/positions';
import { ReactLoroPlugin } from '../react';
import { ILoroService } from '../service';
import { MemoryRoom } from './room';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const MARKDOWN = 'hello world\n\n```ts\nconst x = 1\n```';

let roots: Root[] = [];
const restores: Array<() => void> = [];

// jsdom has no layout: give ranges a rect and elements an offset parent.
beforeEach(() => {
  const rect = { bottom: 20, height: 20, left: 10, right: 30, top: 0, width: 20, x: 10, y: 0 };
  const rangeProto = Range.prototype as any;
  const previousRects = rangeProto.getClientRects;
  const previousRect = rangeProto.getBoundingClientRect;
  rangeProto.getClientRects = () =>
    Object.assign([{ ...rect, toJSON: () => rect }], { item: () => null });
  rangeProto.getBoundingClientRect = () => ({ ...rect, toJSON: () => rect });
  const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
    configurable: true,
    get: () => document.body,
  });
  restores.push(() => {
    rangeProto.getClientRects = previousRects;
    rangeProto.getBoundingClientRect = previousRect;
    if (offsetParent) Object.defineProperty(HTMLElement.prototype, 'offsetParent', offsetParent);
  });
});

afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  restores.splice(0).forEach((restore) => restore());
  document.body.innerHTML = '';
});

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

async function mount(room: MemoryRoom, peerId: number, username: string) {
  const doc = new LoroDoc();
  doc.setPeerId(peerId);
  const kernel = Editor.createEditor();
  kernel.registerPlugin(CodemirrorPlugin);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  roots.push(root);
  await act(async () =>
    root.render(
      <ReactEditor editor={kernel}>
        <ReactPlainText>
          <ReactEditorContent content={MARKDOWN} type="markdown" />
        </ReactPlainText>
        <ReactLoroPlugin
          cursorColor="#ff0000"
          doc={doc}
          id="page"
          providerFactory={(_id, shared) => room.provider(shared)}
          username={username}
        />
      </ReactEditor>,
    ),
  );
  await settle();
  return { doc, editor: kernel.getLexicalEditor()!, kernel: kernel as IEditor };
}

const $firstText = (): string => {
  let node: LexicalNode | null = $getRoot().getFirstChild();
  while (node && $isElementNode(node)) node = node.getFirstChild();
  if (!$isTextNode(node)) throw new Error('no text');
  return node.getKey();
};
const textKey = (editor: LexicalEditor) => editor.getEditorState().read($firstText);
const codeKey = (editor: LexicalEditor) =>
  editor.getEditorState().read(() => $getRoot().getChildAtIndex(1)!.getKey());

describe('ReactLoroPlugin', () => {
  it('publishes the caret as a Loro position and renders it in the peer with the Yjs cursor DOM', async () => {
    const room = new MemoryRoom();
    const ada = await mount(room, 1, 'Ada');
    const bob = await mount(room, 2, 'Bob');
    expect(bob.kernel.getDocument('markdown')).toBe(ada.kernel.getDocument('markdown'));

    await act(async () => {
      ada.editor.update(
        () => {
          const node = $getRoot().getFirstDescendant();
          if ($isTextNode(node)) node.select(2, 5);
        },
        { discrete: true },
      );
    });
    await settle();

    const service = bob.kernel.requireService(ILoroService)!;
    const state = service.getState()!;
    const remote = service.getAwarenessUsers().find((user) => user.state.name === 'Ada')!;
    expect(remote.clientId).toBe(ada.doc.peerIdStr);
    const anchor = decodePosition(state.binding!, remote.state.anchorPos);
    const focus = decodePosition(state.binding!, remote.state.focusPos);
    expect(anchor).toEqual({ key: textKey(bob.editor), offset: 2, type: 'text' });
    expect(focus).toEqual({ key: textKey(bob.editor), offset: 5, type: 'text' });

    await act(async () => {
      bob.editor.update(() => {}, { discrete: true });
    });
    const cursor = state.cursors.get(ada.doc.peerIdStr)!;
    expect(cursor.selection?.anchor).toEqual({ key: textKey(bob.editor), offset: 2 });
    expect(cursor.selection?.name.textContent).toBe('Ada');
    expect(cursor.selection?.caret.style.backgroundColor).toBe('rgb(255, 0, 0)');
    expect(cursor.selection?.caret.isConnected).toBe(true);
    expect(cursor.selection?.selections.length).toBeGreaterThan(0);
  });

  it('locks a code block for peers by its TreeID, not the local node key', async () => {
    const room = new MemoryRoom();
    const ada = await mount(room, 1, 'Ada');
    const bob = await mount(room, 2, 'Bob');
    const adaLocks = ada.kernel.requireService(ICodemirrorEditLockService)!;
    const bobLocks = bob.kernel.requireService(ICodemirrorEditLockService)!;

    await act(async () => {
      expect(adaLocks.acquireLock(codeKey(ada.editor), 'CodeMirror block')).toBe(true);
    });
    expect(bobLocks.getRemoteLockOwner(codeKey(bob.editor))?.name).toBe('Ada');
    expect(bobLocks.acquireLock(codeKey(bob.editor), 'CodeMirror block')).toBe(false);

    await act(async () => adaLocks.releaseLock(codeKey(ada.editor)));
    await settle();
    expect(bobLocks.getRemoteLockOwner(codeKey(bob.editor))).toBeNull();
  });
});
