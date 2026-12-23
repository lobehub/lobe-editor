import { LoroDoc } from 'loro-crdt';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { getBlockLocator } from '@/plugins/virtualization/locator/registry';
import { ReactVirtualizedPlainText } from '@/plugins/virtualization/react';
import { islandPlugins } from '@/plugins/virtualization/react/islandPlugins';
import {
  installLayout,
  installResizeObservers,
} from '@/plugins/virtualization/__tests__/dom-harness';
import { documentJson } from '@/plugins/virtualization/__tests__/fixtures';

import { LoroPlugin } from '../plugin';
import { MemoryRoom } from './room';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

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
});
afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('LoroPlugin on the virtualized surface', () => {
  it('is never copied into an island', () => {
    expect(islandPlugins([[LoroPlugin, { id: 'page' }]])).toEqual([]);
  });

  it('falls back to the standard surface, so no island binds to the shared doc', async () => {
    const room = new MemoryRoom();
    const providerFactory = vi.fn((_id: string, doc: LoroDoc) => room.provider(doc));
    const kernel = Editor.createEditor();
    kernel.registerPlugin(LoroPlugin, { doc: new LoroDoc(), id: 'page', providerFactory });
    const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
    roots.push(root);
    await act(async () =>
      root.render(
        <ReactEditor editor={kernel}>
          <ReactVirtualizedPlainText
            content={documentJson(60)}
            estimateBlockHeight={() => 100}
            overscan={0}
            preserveCapacity={0}
            scrollContainer={layout.viewport}
          />
        </ReactEditor>,
      ),
    );
    for (let i = 0; i < 50 && !getBlockLocator(kernel.getLexicalEditor()); i++) await settle(10);
    await settle();

    expect(document.querySelector('[data-virtual-editor]')).toBeNull();
    expect(getBlockLocator(kernel.getLexicalEditor()!)?.virtual).toBe(false);
    expect(providerFactory).toHaveBeenCalledTimes(1);
  });
});
