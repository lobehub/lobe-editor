import type { Provider, ProviderAwareness, UserState } from '@lexical/yjs';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc } from 'yjs';

import Editor from '@/editor-kernel';
import { KernelPlugin } from '@/editor-kernel/plugin';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { YjsPlugin } from '@/plugins/yjs/plugin';
import type { IEditor, IEditorKernel } from '@/types';

import type { EditorRecycler } from '../core/recycler';
import { getBlockLocator } from '../locator/registry';
import { ReactVirtualizedPlainText } from '../react';
import { installLayout, installResizeObservers } from './dom-harness';
import { documentJson } from './fixtures';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

class OfflineProvider implements Provider {
  awareness: ProviderAwareness = {
    getLocalState: () => null,
    getStates: () => new Map<number, UserState>(),
    off: () => undefined,
    on: () => undefined,
    setLocalState: () => undefined,
    setLocalStateField: () => undefined,
  };
  listeners = new Map<string, Set<(value: any) => void>>();
  constructor(readonly doc: Doc) {}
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

let layout: ReturnType<typeof installLayout>;
let roots: Root[] = [];
const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

async function render(kernel: IEditor) {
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
}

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
  vi.unstubAllGlobals();
});

describe('plugins that own external state', () => {
  it('keeps YjsPlugin on the document editor: no island binds to the shared doc', async () => {
    const doc = new Doc();
    const provider = new OfflineProvider(doc);
    const providerFactory = vi.fn(() => provider);
    const kernel = Editor.createEditor();
    kernel.registerPlugin(YjsPlugin, { id: 'page', providerFactory, yjsDoc: doc });
    await render(kernel);

    const canvas = document.querySelector('[data-virtual-editor]') as HTMLElement & {
      virtualEditor: EditorRecycler;
    };
    expect(canvas).not.toBeNull();
    expect(getBlockLocator(kernel.getLexicalEditor()!)?.virtual).toBe(true);
    // Only the document editor opened a binding.
    expect(providerFactory).toHaveBeenCalledTimes(1);
    for (const island of canvas.virtualEditor.islands.values())
      expect(
        (island.kernel as IEditorKernel)
          .getPlugins()
          .map((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin).pluginName),
      ).not.toContain('YjsPlugin');
  });

  it('falls back to the standard surface when the document editor has a plugin marked "unsupported"', async () => {
    class Unsupported extends KernelPlugin {
      static pluginName = 'UnsupportedSurfaceTestPlugin';
      static virtualIsland = 'unsupported' as const;
    }
    const kernel = Editor.createEditor();
    kernel.registerPlugin(Unsupported as never);
    await render(kernel);
    expect(document.querySelector('[data-virtual-editor]')).toBeNull();
    const master = kernel.getLexicalEditor()!;
    expect(master.getRootElement()).not.toBeNull();
    expect(getBlockLocator(master)?.virtual).toBe(false);
  });

  it('never copies a plugin marked virtualIsland "exclude" or "unsupported" into an island', async () => {
    class MasterOnly extends KernelPlugin {
      static pluginName = 'MasterOnlyTestPlugin';
      static virtualIsland = 'exclude' as const;
    }
    class Unsupported extends KernelPlugin {
      static pluginName = 'UnsupportedTestPlugin';
      static virtualIsland = 'unsupported' as const;
    }
    const { islandPlugins } = await import('../react/islandPlugins');
    const plugins = islandPlugins([
      [MasterOnly as never, {}],
      [Unsupported as never, {}],
      [YjsPlugin, {}],
    ]);
    expect(plugins).toEqual([]);

    const kernel = Editor.createEditor();
    kernel.registerPlugin(MasterOnly as never);
    await render(kernel);
    const canvas = document.querySelector('[data-virtual-editor]') as HTMLElement & {
      virtualEditor: EditorRecycler;
    };
    const islands = [...canvas.virtualEditor.islands.values()];
    expect(islands.length).toBeGreaterThan(0);
    for (const island of islands)
      expect(
        (island.kernel as IEditorKernel)
          .getPlugins()
          .map((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin).pluginName),
      ).not.toContain('MasterOnlyTestPlugin');
    expect((kernel as IEditorKernel).getPlugins().length).toBeGreaterThan(0);
  });
});
