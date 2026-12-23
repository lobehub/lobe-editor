import type { Provider, ProviderAwareness, UserState } from '@lexical/yjs';
import {
  $createRangeSelection,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  type LexicalEditor,
} from 'lexical';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyUpdate, Doc } from 'yjs';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import type { EditorRecycler } from '@/plugins/virtualization/core/recycler';
import { getBlockLocator } from '@/plugins/virtualization/locator/registry';
import { ReactVirtualizedPlainText } from '@/plugins/virtualization/react';
import {
  installLayout,
  installResizeObservers,
} from '@/plugins/virtualization/__tests__/dom-harness';
import { documentJson } from '@/plugins/virtualization/__tests__/fixtures';
import type { IEditorKernel } from '@/types';

import { YjsPlugin } from '../plugin';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

class LinkedProvider implements Provider {
  awareness: ProviderAwareness = {
    getLocalState: () => null,
    getStates: () => new Map<number, UserState>(),
    off: () => undefined,
    on: () => undefined,
    setLocalState: () => undefined,
    setLocalStateField: () => undefined,
  };
  listeners = new Map<string, Set<(value: any) => void>>();
  connect() {}
  disconnect() {}
  on(type: string, listener: any) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  off(type: string, listener: any) {
    this.listeners.get(type)?.delete(listener);
  }
  emit(type: string, value: unknown) {
    this.listeners.get(type)?.forEach((listener) => listener(value));
  }
}

/** Two docs that exchange every update, as two clients of one room. */
function linkedDocs() {
  const docs = [new Doc(), new Doc()];
  docs[0].clientID = 101;
  docs[1].clientID = 202;
  docs.forEach((doc, index) =>
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'remote') applyUpdate(docs[1 - index], update, 'remote');
    }),
  );
  return docs;
}

let layout: ReturnType<typeof installLayout>;
let roots: Root[] = [];
const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

beforeEach(() => {
  installResizeObservers();
  layout = installLayout({ blockHeight: 100, viewportHeight: 600 });
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
});
afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function mount(doc: Doc) {
  const provider = new LinkedProvider();
  const kernel = Editor.createEditor() as IEditorKernel;
  kernel.registerPlugin(YjsPlugin, { id: 'page', providerFactory: () => provider, yjsDoc: doc });
  const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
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
          scrollContainer={layout.viewport}
        />
      </ReactEditor>,
    ),
  );
  for (let i = 0; i < 50 && !getBlockLocator(kernel.getLexicalEditor()); i++) await settle(10);
  await act(() => provider.emit('sync', true));
  await settle();
  const master = kernel.getLexicalEditor()!;
  const canvases = document.querySelectorAll('[data-virtual-editor]');
  const canvas = canvases[canvases.length - 1] as HTMLElement & { virtualEditor?: EditorRecycler };
  return { canvas, kernel, locator: getBlockLocator(master)!, master };
}

const textOf = (master: LexicalEditor, index: number) =>
  master.read(() => $getRoot().getChildAtIndex(index)!.getTextContent());

const typeIn = (island: LexicalEditor, text: string) =>
  act(() => {
    island.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    island.update(
      () => {
        const block = $getRoot().getFirstChild();
        const node = $isElementNode(block) ? block.getFirstDescendant() : null;
        if (!$isTextNode(node)) return;
        const selection = $createRangeSelection();
        selection.anchor.set(node.getKey(), node.getTextContentSize(), 'text');
        selection.focus.set(node.getKey(), node.getTextContentSize(), 'text');
        $setSelection(selection);
        const current = $getSelection();
        if ($isRangeSelection(current)) current.insertText(text);
      },
      { discrete: true },
    );
  });

describe('YjsPlugin on the virtualized surface', () => {
  it('stays on the document editor and converges two virtualized editors', async () => {
    const [docA, docB] = linkedDocs();
    const ada = await mount(docA);
    const bob = await mount(docB);
    expect(ada.locator.virtual).toBe(true);
    expect(bob.locator.virtual).toBe(true);

    await typeIn(ada.locator.editorOf('b1')!, ' from Ada');
    await settle();
    expect(textOf(bob.master, 1)).toBe('Text 1 from Ada');
    expect(bob.locator.element('b1')?.textContent).toBe('Text 1 from Ada');

    await typeIn(bob.locator.editorOf('b2')!, ' from Bob');
    await settle();
    expect(textOf(ada.master, 2)).toBe('Text 2 from Bob');
    expect(textOf(ada.master, 3)).toBe('Text 3');
    expect(ada.master.read(() => $getRoot().getChildrenSize())).toBe(
      bob.master.read(() => $getRoot().getChildrenSize()),
    );
  });

  it("keeps a collaborator's edit to the block being composed with an IME", async () => {
    const [docA, docB] = linkedDocs();
    const ada = await mount(docA);
    const bob = await mount(docB);
    const island = ada.locator.editorOf('b1')!;
    const composing = vi.spyOn(island, 'isComposing').mockReturnValue(true);
    const other = bob.locator.editorOf('b1')!;
    await act(() => {
      other.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      other.update(
        () => {
          const block = $getRoot().getFirstChild();
          const node = $isElementNode(block) ? block.getFirstDescendant() : null;
          if (!$isTextNode(node)) return;
          const selection = $createRangeSelection();
          selection.anchor.set(node.getKey(), 0, 'text');
          selection.focus.set(node.getKey(), 0, 'text');
          $setSelection(selection);
          selection.insertText('Remote ');
        },
        { discrete: true },
      );
    });
    await settle();
    expect(textOf(ada.master, 1)).toBe('Remote Text 1');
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
