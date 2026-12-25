import { $getRoot } from 'lexical';
import { act, createContext, type ReactNode, use } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { useTranslation } from '@/editor-kernel/react/useTranslation';
import { ReactEditorContent, ReactPlainText } from '@/plugins/common/react';
import { HRPlugin } from '@/plugins/hr/plugin';
import type { IEditor } from '@/types';

import type { EditorRecycler } from '../core/recycler';
import { getBlockLocator } from '../locator/registry';
import { ReactVirtualizedPlainText } from '../react';
import { installLayout, installResizeObservers } from './dom-harness';
import { documentJson } from './fixtures';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const BLOCK_HEIGHT = 100;
const VIEWPORT_HEIGHT = 600;
const estimateBlockHeight = () => BLOCK_HEIGHT;

let layout: ReturnType<typeof installLayout>;
let resize: ReturnType<typeof installResizeObservers>;
let roots: Root[] = [];

const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

async function render({
  blocks = 60,
  document: doc = documentJson(blocks),
  kernel = Editor.createEditor(),
  preserveCapacity = 0,
  selectionPinLimit,
  wrap = (node) => node,
}: {
  selectionPinLimit?: number;
  wrap?: (node: ReactNode) => ReactNode;
  blocks?: number;
  document?: unknown;
  kernel?: IEditor;
  preserveCapacity?: number;
} = {}) {
  const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
  roots.push(root);
  await act(async () =>
    root.render(
      wrap(
        <ReactEditor editor={kernel}>
          <ReactVirtualizedPlainText
            content={doc}
            estimateBlockHeight={estimateBlockHeight}
            overscan={0}
            preserveCapacity={preserveCapacity}
            scrollContainer={layout.viewport}
            selectionPinLimit={selectionPinLimit}
          />
        </ReactEditor>,
      ),
    ),
  );
  const master = () => kernel.getLexicalEditor()!;
  for (let i = 0; i < 50 && !getBlockLocator(kernel.getLexicalEditor()); i++) await settle(10);
  await settle();
  const canvas = document.querySelector('[data-virtual-editor]') as HTMLElement & {
    virtualEditor: EditorRecycler;
  };
  return {
    canvas,
    controller: canvas.virtualEditor,
    kernel,
    locator: getBlockLocator(master())!,
    master,
    root,
  };
}

const contentElement = () =>
  document.querySelector<HTMLElement>('[data-virtual-editor]')!.parentElement!;
const measuredOffset = (element: HTMLElement) =>
  element.getBoundingClientRect().top - contentElement().getBoundingClientRect().top;
const scrollTo = async (top: number) => {
  await act(async () => {
    layout.viewport.scrollTop = top;
    layout.viewport.dispatchEvent(new Event('scroll'));
  });
  await settle();
};
const mountedBlocks = () => document.querySelectorAll('[data-virtual-editor-content] > *').length;

beforeEach(() => {
  resize = installResizeObservers();
  layout = installLayout({ blockHeight: BLOCK_HEIGHT, viewportHeight: VIEWPORT_HEIGHT });
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('virtualized read-only surface', () => {
  it('finds a mounted block, its island editor and nothing for an unknown id', async () => {
    const { locator, master } = await render();
    expect(locator.virtual).toBe(true);
    const first = locator.element('b1');
    expect(first?.textContent).toBe('Text 1');
    const island = locator.editorOf('b1');
    expect(island).not.toBeNull();
    expect(island).not.toBe(master());
    expect(
      island!.getElementByKey(island!.read(() => $getRoot().getChildAtIndex(0)!.getKey())),
    ).toBe(first);
    expect(locator.element('missing')).toBeNull();
    expect(locator.editorOf('missing')).toBeNull();
    expect(locator.offset('missing')).toBeNull();
    await expect(locator.reveal('missing')).resolves.toBeNull();
    // Far blocks are not mounted.
    expect(locator.element('b50')).toBeNull();
    expect(locator.editorOf('b50')).toBeNull();
    // The document editor itself has no DOM.
    expect(master().getRootElement()).toBeNull();
  });

  it('places blocks down the document by estimate and measures them once mounted', async () => {
    const { locator } = await render();
    const offsets = ['b0', 'b5', 'b30', 'b50'].map((id) => locator.offset(id)!);
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
    expect(locator.offset('b2')).toBe(measuredOffset(locator.element('b2')!));
    expect(locator.offset('b40')).toBe(40 * BLOCK_HEIGHT);

    layout.heights.set('Text 40', 260);
    await act(() => locator.reveal('b40'));
    expect(locator.offset('b40')).toBe(measuredOffset(locator.element('b40')!));
    expect(locator.offset('b41')! - locator.offset('b40')!).toBe(260);
  });

  it('reveals a block centred, resolving with its element once it is mounted', async () => {
    const { locator } = await render();
    layout.heights.set('Text 45', 260);
    let revealed = null as HTMLElement | null;
    await act(async () => {
      revealed = await locator.reveal('b45', { block: 'center' });
    });
    expect(revealed!.textContent).toBe('Text 45');
    expect(revealed!.isConnected).toBe(true);
    expect(layout.viewport.scrollTop).toBe(45 * BLOCK_HEIGHT - (VIEWPORT_HEIGHT - 260) / 2);
    await settle();
    expect(locator.element('b45')).toBe(revealed);
  });

  it('reveals a block that measuring the landing pushed out of view again', async () => {
    const { locator } = await render();
    for (const i of [41, 42, 43, 44]) layout.heights.set(`Text ${i}`, 1500);
    let revealed = null as HTMLElement | null;
    await act(async () => {
      revealed = await locator.reveal('b45', { block: 'center' });
    });
    expect(revealed?.textContent).toBe('Text 45');
    expect(locator.element('b45')).toBe(revealed);
  });

  it('notifies subscribers when blocks mount or change height', async () => {
    const { locator } = await render();
    const listener = vi.fn();
    const unsubscribe = locator.subscribe(listener);
    layout.heights.set('Text 0', 250);
    await act(async () => resize.resizeAll());
    await settle();
    expect(listener).toHaveBeenCalled();
    expect(locator.offset('b1')).toBe(250);

    listener.mockClear();
    await scrollTo(3000);
    expect(locator.element('b31')).not.toBeNull();
    expect(listener).toHaveBeenCalled();

    unsubscribe();
    listener.mockClear();
    layout.heights.set('Text 0', 300);
    await act(async () => resize.resizeAll());
    await settle();
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps the DOM block count bounded while scrolling a 2000-block document', async () => {
    const { controller, locator } = await render({ blocks: 2000, preserveCapacity: 8 });
    const counts: number[] = [];
    for (let top = 0; top <= 1990 * BLOCK_HEIGHT; top += 97 * BLOCK_HEIGHT) {
      await scrollTo(top);
      counts.push(mountedBlocks());
    }
    await scrollTo(1990 * BLOCK_HEIGHT);
    expect(locator.element('b1995')?.textContent).toBe('Text 1995');
    // Viewport 600 / 100 per block, no overscan: about 7 blocks in the document at once.
    expect(Math.max(...counts)).toBeLessThanOrEqual(8);
    expect(Math.min(...counts)).toBeGreaterThan(0);
    // Islands (live editors) stay bounded too: visible + free pool + preserved.
    expect(controller.islands.size).toBeLessThanOrEqual(16 + 8);
  }, 20_000);

  it('renders islands with the document editor ids and never mints or rewrites one', async () => {
    const kernel = Editor.createEditor();
    const doc = documentJson(60);
    const { controller, master } = await render({ document: doc, kernel });
    const before = JSON.stringify(master().getEditorState().toJSON());
    await scrollTo(2000);
    await scrollTo(0);
    expect(JSON.stringify(master().getEditorState().toJSON())).toBe(before);
    const masterBlocks = master().getEditorState().toJSON().root.children;
    let checked = 0;
    for (const island of controller.islands.values()) {
      const editor = island.kernel.getLexicalEditor();
      if (!editor || !island.ids.length) continue;
      const children = editor.getEditorState().toJSON().root.children;
      const index = controller.indexOf(island.ids[0])!;
      expect(children).toEqual([masterBlocks[index]]);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('builds islands from the document editor plugins, decorators included', async () => {
    const kernel = Editor.createEditor();
    kernel.registerPlugin(HRPlugin, {
      decorator: () => <span data-testid="hr-decorator">hr</span>,
    });
    const doc = documentJson(10);
    doc.root.children.splice(1, 0, {
      $: { properties: { nodeId: 'rule' } },
      type: 'horizontalrule',
      version: 1,
    } as never);
    kernel.updateTheme('hostTheme', 'host-class');
    const { controller, locator } = await render({ document: doc, kernel });
    await vi.waitFor(() =>
      expect(locator.element('rule')?.querySelector('[data-testid="hr-decorator"]')).not.toBeNull(),
    );
    // Theme classes the document editor holds (including ones set at runtime) reach the islands.
    for (const island of controller.islands.values())
      expect((island.kernel.getTheme() as Record<string, unknown>).hostTheme).toBe('host-class');
  });

  it('gives island decorators the document editor locale and the React context above the surface', async () => {
    const HostContext = createContext('none');
    function Label() {
      const t = useTranslation();
      return <span data-testid="label">{`${t('cancel')}|${use(HostContext)}`}</span>;
    }
    const kernel = Editor.createEditor();
    kernel.registerPlugin(HRPlugin, { decorator: () => <Label /> });
    kernel.registerLocale({ cancel: '取消' });
    const other = Editor.createEditor();
    other.registerLocale({ cancel: 'Abbrechen' });
    const doc = documentJson(60);
    doc.root.children.splice(1, 0, {
      $: { properties: { nodeId: 'rule' } },
      type: 'horizontalrule',
      version: 1,
    } as never);
    const { locator } = await render({
      document: doc,
      kernel,
      wrap: (node) => <HostContext value="host">{node}</HostContext>,
    });
    const label = () =>
      locator.element('rule')?.querySelector('[data-testid="label"]')?.textContent;
    await vi.waitFor(() => expect(label()).toBe('取消|host'));

    // A locale set after the islands exist reaches the next island rendering the block.
    kernel.registerLocale({ cancel: 'Annuler' });
    await scrollTo(3000);
    expect(locator.element('rule')).toBeNull();
    await scrollTo(0);
    await vi.waitFor(() => expect(label()).toBe('Annuler|host'));
  });

  it('keeps the blocks holding a text selection mounted while the reader scrolls away', async () => {
    const { locator } = await render();
    const select = (from: string, to: string) => {
      const selection = document.getSelection()!;
      const start =
        locator.element(from)!.firstChild!.firstChild ?? locator.element(from)!.firstChild!;
      const end = locator.element(to)!.firstChild!.firstChild ?? locator.element(to)!.firstChild!;
      selection.setBaseAndExtent(start, 1, end, 2);
      document.dispatchEvent(new Event('selectionchange'));
    };
    act(() => select('b1', 'b4'));
    const anchor = document.getSelection()!.anchorNode!;
    await scrollTo(3000);
    // Both ends and the rows between stay mounted, so the selection (and a copy of it) is whole.
    expect(locator.element('b1')?.contains(anchor)).toBe(true);
    expect(anchor.isConnected).toBe(true);
    for (const id of ['b2', 'b3', 'b4']) expect(locator.element(id)).not.toBeNull();
    expect(document.getSelection()!.toString()).toContain('ext 2');
    // The view itself still mounts.
    expect(locator.element('b31')).not.toBeNull();

    // Once the selection is gone, the blocks are released.
    act(() => {
      document.getSelection()!.removeAllRanges();
      document.dispatchEvent(new Event('selectionchange'));
    });
    await scrollTo(3100);
    expect(locator.element('b1')).toBeNull();
  });

  it('keeps only the selection ends mounted past the pinned-row cap', async () => {
    const { locator } = await render({ selectionPinLimit: 3 });
    act(() => {
      const selection = document.getSelection()!;
      selection.setBaseAndExtent(
        locator.element('b0')!.firstChild!.firstChild!,
        0,
        locator.element('b5')!.firstChild!.firstChild!,
        1,
      );
      document.dispatchEvent(new Event('selectionchange'));
    });
    await scrollTo(3000);
    expect(locator.element('b0')).not.toBeNull();
    expect(locator.element('b5')).not.toBeNull();
    expect(locator.element('b2')).toBeNull();
  });

  it('uses the standard surface typography: the same root class, variables and variant attribute', async () => {
    await render({ blocks: 10 });
    const virtualRoot =
      document.querySelector('[data-virtual-editor]')!.parentElement!.parentElement!;
    const standardHost = document.body.appendChild(document.createElement('div'));
    const standard = createRoot(standardHost);
    roots.push(standard);
    await act(async () =>
      standard.render(
        <ReactEditor editor={Editor.createEditor()}>
          <ReactPlainText editable={false}>
            <ReactEditorContent content={documentJson(1)} type="json" />
          </ReactPlainText>
        </ReactEditor>,
      ),
    );
    const standardRoot = standardHost.firstElementChild as HTMLElement;
    expect(virtualRoot.getAttribute('data-lobe-editor-variant')).toBe('document');
    expect(virtualRoot.className).toBe(standardRoot.className);
    expect(virtualRoot.getAttribute('style')).toBe(standardRoot.getAttribute('style'));
  });

  it('marks first, last and after-heading blocks so sibling rules work inside one-block islands', async () => {
    const doc = documentJson(6);
    doc.root.children[2] = {
      ...doc.root.children[2],
      tag: 'h2',
      type: 'heading',
    } as never;
    const { locator } = await render({ document: doc });
    expect(locator.element('b0')?.hasAttribute('data-document-first')).toBe(true);
    expect(locator.element('b1')?.hasAttribute('data-document-first')).toBe(false);
    expect(locator.element('b5')?.hasAttribute('data-document-last')).toBe(true);
    expect(locator.element('b4')?.hasAttribute('data-document-last')).toBe(false);
    expect(locator.element('b3')?.hasAttribute('data-after-heading')).toBe(true);
    expect(locator.element('b2')?.hasAttribute('data-after-heading')).toBe(false);
    expect(locator.element('b4')?.hasAttribute('data-after-heading')).toBe(false);
  });

  it('gives island headings the document-wide anchor slugs and follows the location hash', async () => {
    const doc = documentJson(60);
    for (const index of [2, 40])
      doc.root.children[index] = {
        ...doc.root.children[index],
        children: [{ ...doc.root.children[index].children[0], text: 'Intro' }],
        tag: 'h2',
        type: 'heading',
      } as never;
    const { locator } = await render({ document: doc });
    // Deduplicated over the whole document, not within one island.
    expect(locator.element('b2')?.id).toBe('intro');
    expect(locator.element('b40')).toBeNull();
    await scrollTo(3800);
    expect(locator.element('b40')?.id).toBe('intro-1');

    await scrollTo(0);
    expect(locator.element('b40')).toBeNull();
    await act(async () => {
      window.location.hash = '#intro-1';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await vi.waitFor(() => expect(locator.element('b40')?.id).toBe('intro-1'));
    expect(layout.viewport.scrollTop).toBe(40 * BLOCK_HEIGHT);
    window.location.hash = '';
  });

  it('does not record island rebinds in island undo history (it would grow with every scroll)', async () => {
    const { controller } = await render({ blocks: 120 });
    for (let pass = 0; pass < 2; pass++)
      for (let top = 0; top <= 11_000; top += 700) await scrollTo(top);
    const stacks = [...controller.islands.values()].map(
      (island) => island.kernel.getHistoryState().undoStack.length,
    );
    expect(stacks.length).toBeGreaterThan(0);
    expect(Math.max(...stacks)).toBe(0);
  }, 20_000);

  it('follows the document editor: a new document rebinds the mounted islands', async () => {
    const { kernel, locator } = await render();
    await act(async () => {
      kernel.setDocument('json', documentJson(60, { 1: ['Changed'] }), { keepId: true });
    });
    await settle();
    expect(locator.element('b1')?.textContent).toBe('Changed');
  });

  it('removes its locator and destroys its islands on unmount', async () => {
    const { controller, master, root } = await render();
    const islands = [...controller.islands.values()];
    expect(islands.length).toBeGreaterThan(0);
    act(() => root.unmount());
    roots = roots.filter((item) => item !== root);
    expect(getBlockLocator(master())).toBeNull();
    for (const island of islands) expect(island.kernel.getLexicalEditor()).toBeNull();
  });
});
