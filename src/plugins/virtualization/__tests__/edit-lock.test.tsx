import { MotionProvider } from '@lobehub/ui';
import { $getRoot, COLLABORATION_TAG } from 'lexical';
import { motion } from 'motion/react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { CodemirrorPlugin } from '@/plugins/codemirror-block/plugin';
import { ReactCodemirrorPlugin } from '@/plugins/codemirror-block/react';
import type { CodeMirrorNode } from '@/plugins/codemirror-block/node/CodeMirrorNode';
import {
  type CodemirrorEditLockProvider,
  ICodemirrorEditLockService,
} from '@/plugins/codemirror-block/service';
import type { IEditor, IEditorKernel } from '@/types';

import type { EditorRecycler } from '../core/recycler';
import { getBlockLocator } from '../locator/registry';
import { ReactVirtualizedPlainText } from '../react';
import { installLayout, installResizeObservers } from './dom-harness';
import { documentJson } from './fixtures';

/** CodeMirror loads from a CDN; a stand-in keeps the value and the listeners. */
const views: { value: string }[] = [];
vi.mock('@/plugins/codemirror-block/lib', () => ({
  loadCodeMirror: async () => ({
    fromTextArea: (_: unknown, options: { value?: string }) => {
      const view = {
        blur() {},
        destroy() {},
        focus() {},
        getValue: () => view.value,
        hasFocus: () => false,
        on() {},
        optionHelper: { theme: { reconfigure: () => ({}) } },
        setOption() {},
        setValue(value: string) {
          view.value = value;
        },
        value: options.value ?? '',
        view: { constructor: { theme: () => ({}) }, dispatch() {} },
      };
      views.push(view);
      return view;
    },
  }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let layout: ReturnType<typeof installLayout>;
let roots: Root[] = [];
const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

const content = () => {
  const doc = documentJson(10);
  (doc.root.children as unknown[])[2] = {
    $: { properties: { nodeId: 'code2' } },
    code: 'let a = 1;',
    codeTheme: 'default',
    language: 'javascript',
    type: 'code',
    version: 1,
  };
  return doc;
};

/** A collaboration lock provider on the document editor, as ReactLoroPlugin registers. */
function lockProvider() {
  const calls: string[] = [];
  const listeners = new Set<() => void>();
  let locked: string | null = null;
  const provider: CodemirrorEditLockProvider = {
    acquireLock: (key) => {
      calls.push(`acquire ${key}`);
      return locked !== key;
    },
    getRemoteLockOwner: (key) =>
      locked === key ? { id: 2, lock: { key, updatedAt: 0 }, name: 'Bob' } : null,
    releaseLock: (key) => void calls.push(`release ${key}`),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const lock = (key: string | null) => {
    locked = key;
    listeners.forEach((listener) => listener());
  };
  return { calls, lock, provider };
}

async function render(children?: React.ReactNode) {
  const kernel: IEditor = Editor.createEditor().registerPlugins([CodemirrorPlugin]);
  const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
  roots.push(root);
  await act(async () =>
    root.render(
      <MotionProvider motion={motion}>
        <ReactEditor editor={kernel}>
          <ReactVirtualizedPlainText
            content={content()}
            editable
            estimateBlockHeight={() => 100}
            overscan={0}
            preserveCapacity={0}
            scrollContainer={layout.viewport}
          />
          {children}
        </ReactEditor>
      </MotionProvider>,
    ),
  );
  for (let i = 0; i < 50 && !getBlockLocator(kernel.getLexicalEditor()); i++) await settle(10);
  await settle();
  const master = kernel.getLexicalEditor()!;
  const canvas = document.querySelector('[data-virtual-editor]') as HTMLElement & {
    virtualEditor: EditorRecycler;
  };
  const island = [...canvas.virtualEditor.islands.values()].find((item) =>
    item.ids.includes('code2'),
  )!;
  const islandKernel = island.kernel as IEditorKernel;
  const islandKey = islandKernel
    .getLexicalEditor()!
    .read(() => $getRoot().getFirstChild()!.getKey());
  const masterKey = master.read(() => $getRoot().getChildAtIndex(2)!.getKey());
  return {
    islandKey,
    islandService: islandKernel.requireService(ICodemirrorEditLockService)!,
    kernel,
    masterKey,
  };
}

beforeEach(() => {
  installResizeObservers();
  layout = installLayout({ blockHeight: 100, viewportHeight: 600 });
});
afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('CodeMirror edit lock on the virtualized surface', () => {
  it("takes and releases the document editor's lock for the block under its document key", async () => {
    const { islandKey, islandService, kernel, masterKey } = await render();
    const { calls, provider } = lockProvider();
    kernel.requireService(ICodemirrorEditLockService)!.registerProvider(provider);
    expect(islandKey).not.toBe(masterKey);

    expect(islandService.acquireLock(islandKey, 'javascript')).toBe(true);
    islandService.releaseLock(islandKey);
    expect(calls).toEqual([`acquire ${masterKey}`, `release ${masterKey}`]);
  });

  it('sees a lock another peer holds on the block, and is told when it changes', async () => {
    const { islandKey, islandService, kernel, masterKey } = await render();
    const { lock, provider } = lockProvider();
    kernel.requireService(ICodemirrorEditLockService)!.registerProvider(provider);
    const changed = vi.fn();
    islandService.subscribe(changed);
    changed.mockClear();

    lock(masterKey);
    expect(changed).toHaveBeenCalled();
    expect(islandService.getRemoteLockOwner(islandKey)?.name).toBe('Bob');
    expect(islandService.acquireLock(islandKey, 'javascript')).toBe(false);
    lock(null);
    expect(islandService.getRemoteLockOwner(islandKey)).toBeNull();
  });

  it('shows a code change made elsewhere (a collaborator) in the mounted CodeMirror view', async () => {
    views.length = 0;
    const { kernel } = await render(<ReactCodemirrorPlugin />);
    await settle(60);
    expect(views.map((view) => view.value)).toContain('let a = 1;');
    await act(() => {
      kernel
        .getLexicalEditor()!
        .update(() => ($getRoot().getChildAtIndex(2) as CodeMirrorNode).setCode('let a = 2;'), {
          discrete: true,
          tag: COLLABORATION_TAG,
        });
    });
    await settle(60);
    expect(views.at(-1)!.value).toBe('let a = 2;');
  });
});
