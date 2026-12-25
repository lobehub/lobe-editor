import { $getRoot, $createTextNode, $isElementNode } from 'lexical';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { ReactEditorContent, ReactPlainText } from '@/plugins/common/react';
import type { IEditor } from '@/types';

import { createDocumentFind, type DocumentFind, type DocumentFindOptions } from '../find';
import { getBlockLocator } from '../locator/registry';
import { ReactBlockLocatorPlugin, ReactVirtualizedPlainText } from '../react';
import { installLayout, installResizeObservers } from './dom-harness';
import { documentJson, type Run } from './fixtures';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const BLOCKS = 60;
const BLOCK_HEIGHT = 100;
const VIEWPORT_HEIGHT = 600;
/** Rendered text runs down its block 10px a character: a match's box is its block's top plus its offset. */
const CHAR_HEIGHT = 10;
const BOLD = 1;
const estimateBlockHeight = () => BLOCK_HEIGHT;

class FakeHighlight {
  priority = 0;
  ranges: Range[];
  constructor(...ranges: Range[]) {
    this.ranges = ranges;
  }
}
const highlights = new Map<string, FakeHighlight>();
const shown = (name: string) =>
  (highlights.get(name)?.ranges ?? []).map((range) => range.toString());
const currentRange = () => highlights.get('lobe-editor-find-current')?.ranges[0] ?? null;

let layout: ReturnType<typeof installLayout>;
let roots: Root[] = [];
const finds: DocumentFind[] = [];

const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

async function render(virtual: boolean, blocks: Record<number, Run[]> = {}) {
  const kernel: IEditor = Editor.createEditor();
  const doc = documentJson(BLOCKS, blocks);
  const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
  roots.push(root);
  await act(async () =>
    root.render(
      <ReactEditor editor={kernel}>
        {virtual ? (
          <ReactVirtualizedPlainText
            content={doc}
            estimateBlockHeight={estimateBlockHeight}
            overscan={0}
            preserveCapacity={0}
            scrollContainer={layout.viewport}
          />
        ) : (
          <>
            <ReactPlainText editable={false}>
              <ReactEditorContent content={documentJson(1)} type="json" />
            </ReactPlainText>
            <ReactBlockLocatorPlugin />
          </>
        )}
      </ReactEditor>,
    ),
  );
  for (let i = 0; i < 50 && !getBlockLocator(kernel.getLexicalEditor()); i++) await settle(10);
  // The standard surface loads its content without ids; load the stored ids like a host would.
  if (!virtual) await act(async () => kernel.setDocument('json', doc, { keepId: true }));
  await settle();
  const master = kernel.getLexicalEditor()!;
  return { locator: getBlockLocator(master)!, master };
}
function find(editor: Parameters<typeof createDocumentFind>[0], options: DocumentFindOptions = {}) {
  const created = createDocumentFind(editor, { settleMs: 0, ...options });
  finds.push(created);
  return created;
}
async function scrollViewport(top: number) {
  await act(async () => {
    layout.viewport.scrollTop = top;
    layout.viewport.dispatchEvent(new Event('scroll'));
  });
  await settle();
}
const inViewport = (range: Range | null) => {
  const box = range!.getBoundingClientRect();
  return box.top >= 0 && box.bottom <= VIEWPORT_HEIGHT;
};

beforeEach(() => {
  highlights.clear();
  installResizeObservers();
  layout = installLayout({ blockHeight: BLOCK_HEIGHT, viewportHeight: VIEWPORT_HEIGHT });
  vi.stubGlobal('Highlight', FakeHighlight);
  vi.stubGlobal('CSS', { ...globalThis.CSS, highlights });
  if (!Range.prototype.getBoundingClientRect)
    Range.prototype.getBoundingClientRect = () => layout.rect(0, 0);
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockImplementation(function (this: Range) {
    const block = layout.topLevelBlock(this.startContainer);
    if (!block) return layout.rect(0, 0, 0);
    const before = document.createRange();
    before.setStart(block, 0);
    before.setEnd(this.startContainer, this.startOffset);
    return layout.rect(layout.topOf(block) + before.toString().length * CHAR_HEIGHT, 20, 60);
  });
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
  vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
  if (!HTMLElement.prototype.scrollBy) HTMLElement.prototype.scrollBy = () => {};
  vi.spyOn(HTMLElement.prototype, 'scrollBy').mockImplementation(function (
    this: HTMLElement,
    options?: ScrollToOptions | number,
  ) {
    if (typeof options === 'object') this.scrollTop += options.top ?? 0;
    this.dispatchEvent(new Event('scroll'));
  });
});
afterEach(() => {
  for (const one of finds.splice(0)) one.dispose();
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const NEEDLE_SPLIT: Run[] = ['a Nee', { format: BOLD, text: 'dle' }, ' here'];

describe.each([
  ['standard', false],
  ['virtualized', true],
] as const)('document find on the %s surface', (_, virtual) => {
  it('counts matches in blocks that are not mounted and reveals and marks one on move', async () => {
    const { locator, master } = await render(virtual, { 0: NEEDLE_SPLIT, 59: ['last needle'] });
    expect(locator.element('b59') === null).toBe(virtual);
    const documentFind = find(master);
    documentFind.setQuery('needle');
    await vi.waitFor(() =>
      expect(documentFind.getSnapshot()).toEqual({ current: 0, query: 'needle', total: 2 }),
    );
    // Split over plain and bold text, it is still one match, marked across both.
    await vi.waitFor(() => expect(shown('lobe-editor-find-current')).toEqual(['Needle']));
    expect(shown('lobe-editor-find')).toEqual(virtual ? ['Needle'] : ['Needle', 'needle']);

    act(() => documentFind.move(1));
    expect(documentFind.getSnapshot().current).toBe(1);
    await vi.waitFor(() => expect(shown('lobe-editor-find-current')).toEqual(['needle']));
    expect(locator.element('b59')!.contains(currentRange()!.startContainer)).toBe(true);
    if (virtual) expect(inViewport(currentRange())).toBe(true);

    act(() => documentFind.move(1));
    expect(documentFind.getSnapshot().current).toBe(0);
    await vi.waitFor(() => expect(shown('lobe-editor-find-current')).toEqual(['Needle']));
  });

  it('follows a document edit and keeps the current match', async () => {
    const { locator, master } = await render(virtual, { 0: NEEDLE_SPLIT, 59: ['last needle'] });
    const documentFind = find(master);
    documentFind.setQuery('needle');
    await vi.waitFor(() => expect(documentFind.getSnapshot().total).toBe(2));
    act(() => documentFind.move(1));
    await vi.waitFor(() => expect(shown('lobe-editor-find-current')).toEqual(['needle']));

    await act(async () =>
      master.update(
        () => {
          const block = $getRoot().getChildAtIndex(5);
          if (!$isElementNode(block)) throw new Error('b5 is a paragraph');
          block.append($createTextNode(' with a needle and a NEEDLE'));
        },
        { discrete: true },
      ),
    );
    await vi.waitFor(() => expect(documentFind.getSnapshot().total).toBe(4));
    expect(documentFind.getSnapshot().current).toBe(3);
    await vi.waitFor(() =>
      expect(locator.element('b59')!.contains(currentRange()!.startContainer)).toBe(true),
    );
  });

  it('shows only the latest of moves asked for in a row', async () => {
    const { locator, master } = await render(virtual, {
      10: ['needle'],
      30: ['needle'],
      50: ['needle'],
      55: ['needle'],
    });
    const documentFind = find(master);
    documentFind.setQuery('needle');
    await vi.waitFor(() => expect(documentFind.getSnapshot().total).toBe(4));
    await vi.waitFor(() => expect(currentRange()).not.toBeNull());
    const reveal = vi.spyOn(locator, 'reveal');
    act(() => {
      documentFind.move(1);
      documentFind.move(1);
      documentFind.move(1);
    });
    expect(documentFind.getSnapshot().current).toBe(3);
    await vi.waitFor(() =>
      expect(locator.element('b55')?.contains(currentRange()!.startContainer)).toBe(true),
    );
    expect(reveal.mock.calls.map(([id]) => id)).toEqual(virtual ? ['b55'] : []);
  });

  it('removes both highlights on dispose and stops following the document', async () => {
    const { master } = await render(virtual, { 0: NEEDLE_SPLIT, 59: ['last needle'] });
    const documentFind = find(master);
    const changes = vi.fn();
    documentFind.subscribe(changes);
    documentFind.setQuery('needle');
    await vi.waitFor(() => expect(shown('lobe-editor-find')).not.toEqual([]));
    documentFind.dispose();
    expect(highlights.has('lobe-editor-find')).toBe(false);
    expect(highlights.has('lobe-editor-find-current')).toBe(false);
    changes.mockClear();
    await act(async () =>
      master.update(() => $getRoot().getFirstChildOrThrow().remove(), { discrete: true }),
    );
    await settle();
    expect(changes).not.toHaveBeenCalled();
  });
});

describe('document find under virtualization', () => {
  it("starts a new query at the first match at or below the top of the reader's view", async () => {
    const { master } = await render(true, {
      2: ['needle thread'],
      20: ['needle'],
      33: ['needle'],
      45: ['thread'],
      50: ['needle thread'],
    });
    await scrollViewport(3000);
    const documentFind = find(master);
    documentFind.setQuery('needle');
    await vi.waitFor(() => expect(documentFind.getSnapshot().total).toBe(4));
    expect(documentFind.getSnapshot().current).toBe(2);

    // Below the view only an unmounted block holds a match.
    documentFind.setQuery('thread');
    await vi.waitFor(() => expect(documentFind.getSnapshot().total).toBe(3));
    expect(documentFind.getSnapshot().current).toBe(1);
    await vi.waitFor(() => expect(shown('lobe-editor-find-current')).toEqual(['thread']));
    expect(inViewport(currentRange())).toBe(true);
  });
});
