import {
  $createRangeSelection,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  type LexicalEditor,
  UNDO_COMMAND,
} from 'lexical';
import { LoroDoc } from 'loro-crdt';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import type { EditorRecycler } from '@/plugins/virtualization/core/recycler';
import { getBlockLocator } from '@/plugins/virtualization/locator/registry';
import { ReactVirtualizedPlainText } from '@/plugins/virtualization/react';
import { islandPlugins } from '@/plugins/virtualization/react/islandPlugins';
import {
  installLayout,
  installResizeObservers,
} from '@/plugins/virtualization/__tests__/dom-harness';
import { documentJson } from '@/plugins/virtualization/__tests__/fixtures';
import type { IEditor, IEditorKernel } from '@/types';

import { LoroPlugin } from '../plugin';
import { ReactLoroPlugin } from '../react';
import { ILoroService } from '../service';
import { MemoryRoom } from './room';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let layout: ReturnType<typeof installLayout>;
let roots: Root[] = [];
const restores: Array<() => void> = [];
const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

beforeEach(() => {
  installResizeObservers();
  layout = installLayout({ blockHeight: 100, viewportHeight: 600 });
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A virtualized, editable page editor on the room, as lobe-chat mounts it with Loro. */
async function mount(room: MemoryRoom, peerId: number, username: string) {
  const doc = new LoroDoc();
  doc.setPeerId(peerId);
  const kernel = Editor.createEditor() as IEditorKernel;
  const providerFactory = vi.fn((_id: string, loroDoc: LoroDoc) => room.provider(loroDoc));
  const viewport = layout.viewport;
  const root = createRoot(viewport.appendChild(document.createElement('div')));
  roots.push(root);
  await act(async () =>
    root.render(
      <ReactEditor editor={kernel}>
        <ReactVirtualizedPlainText
          content={documentJson(60)}
          editable
          estimateBlockHeight={() => 100}
          overscan={0}
          preserveCapacity={0}
          scrollContainer={viewport}
        />
        <ReactLoroPlugin
          doc={doc}
          id="page"
          providerFactory={providerFactory}
          username={username}
        />
      </ReactEditor>,
    ),
  );
  for (let i = 0; i < 50 && !getBlockLocator(kernel.getLexicalEditor()); i++) await settle(10);
  await settle();
  const master = kernel.getLexicalEditor()!;
  const canvases = document.querySelectorAll('[data-virtual-editor]');
  const canvas = canvases[canvases.length - 1] as HTMLElement & { virtualEditor: EditorRecycler };
  return {
    canvas,
    controller: canvas.virtualEditor,
    kernel,
    locator: getBlockLocator(master)!,
    master,
    providerFactory,
  };
}

const textOf = (master: LexicalEditor, index: number) =>
  master.read(() => $getRoot().getChildAtIndex(index)!.getTextContent());

function caret(island: LexicalEditor, offset?: number) {
  island.update(
    () => {
      const block = $getRoot().getFirstChild();
      const text = $isElementNode(block) ? block.getFirstDescendant() : null;
      if (!$isTextNode(text)) return;
      const at = offset ?? text.getTextContentSize();
      const selection = $createRangeSelection();
      selection.anchor.set(text.getKey(), at, 'text');
      selection.focus.set(text.getKey(), at, 'text');
      $setSelection(selection);
    },
    { discrete: true },
  );
}

const typeIn = (island: LexicalEditor, text: string) =>
  act(() => {
    island.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    caret(island);
    island.update(
      () => {
        const selection = $getSelection();
        if ($isRangeSelection(selection)) selection.insertText(text);
      },
      { discrete: true },
    );
  });

describe('LoroPlugin on the virtualized surface', () => {
  it('is never copied into an island', () => {
    expect(islandPlugins([[LoroPlugin, { id: 'page' }]])).toEqual([]);
  });

  it('keeps the binding on the document editor while islands render the document', async () => {
    const room = new MemoryRoom();
    const { controller, kernel, locator, providerFactory } = await mount(room, 1, 'Ada');
    expect(locator.virtual).toBe(true);
    expect(providerFactory).toHaveBeenCalledTimes(1);
    expect(kernel.requireService(ILoroService)?.getState()?.binding).toBeTruthy();
    for (const island of controller.islands.values()) {
      const plugins = (island.kernel as IEditorKernel)
        .getPlugins()
        .map((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin));
      expect(plugins).not.toContain(LoroPlugin);
    }
  });

  it('converges two virtualized editors through the room', async () => {
    const room = new MemoryRoom();
    const ada = await mount(room, 1, 'Ada');
    const bob = await mount(room, 2, 'Bob');
    expect(room.doc.getTree('lexical-tree' as never)).toBeTruthy();

    await typeIn(ada.locator.editorOf('b1')!, ' from Ada');
    await settle();
    expect(textOf(bob.master, 1)).toBe('Text 1 from Ada');
    expect(bob.locator.element('b1')?.textContent).toBe('Text 1 from Ada');

    await typeIn(bob.locator.editorOf('b2')!, ' from Bob');
    await settle();
    expect(textOf(ada.master, 2)).toBe('Text 2 from Bob');
    expect(ada.locator.element('b2')?.textContent).toBe('Text 2 from Bob');
    // Both documents are the same, with the same node ids.
    expect(JSON.stringify(ada.master.getEditorState().toJSON())).toBe(
      JSON.stringify(bob.master.getEditorState().toJSON()),
    );
  });

  it("undoes only this editor's edit through the document editor's Loro history", async () => {
    const room = new MemoryRoom();
    const ada = await mount(room, 1, 'Ada');
    const bob = await mount(room, 2, 'Bob');
    const island = ada.locator.editorOf('b1')!;
    await typeIn(island, ' from Ada');
    await typeIn(bob.locator.editorOf('b2')!, ' from Bob');
    await settle();
    await act(() => {
      island.dispatchCommand(UNDO_COMMAND, undefined);
    });
    await settle();
    expect(textOf(ada.master, 1)).toBe('Text 1');
    expect(textOf(bob.master, 1)).toBe('Text 1');
    expect(textOf(ada.master, 2)).toBe('Text 2 from Bob');
    expect(ada.locator.element('b1')?.textContent).toBe('Text 1');
  });

  it('paints a remote caret in the island that renders it', async () => {
    const room = new MemoryRoom();
    const ada = await mount(room, 1, 'Ada');
    const bob = await mount(room, 2, 'Bob');
    const island = bob.locator.editorOf('b3')!;
    await act(() => {
      island.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      caret(island, 2);
    });
    await settle(60);
    const cursor = [...ada.kernel.requireService(ILoroService)!.getState()!.cursors.values()][0];
    expect(cursor?.name).toBe('Bob');
    expect(cursor?.selection?.selections.length).toBeGreaterThan(0);
    // The caret label sits in Ada's overlay, inside the virtualized surface.
    expect(cursor!.selection!.caret.textContent).toBe('Bob');
    expect(ada.locator.container!.contains(cursor!.selection!.caret)).toBe(true);
  });

  it("keeps a collaborator's edit to the block being composed with an IME", async () => {
    const room = new MemoryRoom();
    const ada = await mount(room, 1, 'Ada');
    const bob = await mount(room, 2, 'Bob');
    const island = ada.locator.editorOf('b1')!;
    const composing = vi.spyOn(island, 'isComposing').mockReturnValue(true);
    // Bob edits the start of the block while Ada composes at its end.
    const other = bob.locator.editorOf('b1')!;
    await act(() => {
      other.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      caret(other, 0);
      other.update(
        () => {
          const selection = $getSelection();
          if ($isRangeSelection(selection)) selection.insertText('Remote ');
        },
        { discrete: true },
      );
    });
    await settle();
    expect(textOf(ada.master, 1)).toBe('Remote Text 1');
    // Composition steps update the island, which writes back.
    await typeIn(island, 'n');
    await settle();
    expect(textOf(ada.master, 1)).toBe('Remote Text 1n');
    composing.mockReturnValue(false);
    await act(() => {
      island.getRootElement()!.dispatchEvent(new CompositionEvent('compositionend'));
    });
    await settle();
    expect(textOf(ada.master, 1)).toBe('Remote Text 1n');
    expect(textOf(bob.master, 1)).toBe('Remote Text 1n');
    expect(ada.locator.element('b1')?.textContent).toBe('Remote Text 1n');
  });
});
