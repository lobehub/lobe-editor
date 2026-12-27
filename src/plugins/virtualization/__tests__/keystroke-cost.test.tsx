import {
  $createRangeSelection,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
} from 'lexical';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { FootnotePlugin } from '@/plugins/footnote/plugin';
import type { IEditor } from '@/types';

import { getBlockLocator } from '../locator/registry';
import { ReactVirtualizedPlainText } from '../react';
import { installLayout, installResizeObservers } from './dom-harness';
import { documentJson, paragraphJson } from './fixtures';

const collect = vi.hoisted(() => ({ calls: 0 }));
vi.mock('@/plugins/footnote/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/plugins/footnote/utils')>();
  return {
    ...actual,
    $collectFootnotes: (...args: Parameters<typeof actual.$collectFootnotes>) => {
      collect.calls++;
      return actual.$collectFootnotes(...args);
    },
  };
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let layout: ReturnType<typeof installLayout>;
let roots: Root[] = [];
const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

const BLOCKS = 2000;

/** A long page with a footnote near the top and its section at the end. */
function longDocument() {
  const doc = documentJson(BLOCKS);
  const children = doc.root.children as any[];
  children[5] = paragraphJson('b5', 'Cites');
  children[5].children.push({ identifier: 'n', type: 'footnote', version: 1 });
  children.push({
    $: { properties: { nodeId: 'notes' } },
    children: [
      {
        children: [{ ...paragraphJson('d-n', 'Note'), $: undefined }],
        direction: null,
        format: '',
        identifier: 'n',
        indent: 0,
        type: 'footnote-definition',
        version: 1,
      },
    ],
    direction: null,
    format: '',
    indent: 0,
    type: 'footnote-section',
    version: 1,
  });
  return doc;
}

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
});

describe('the cost of a keystroke on a long virtualized page', () => {
  it('serializes and re-collects only what the keystroke changed', async () => {
    const kernel: IEditor = Editor.createEditor().registerPlugins([
      [FootnotePlugin, { decorator: () => <span>[n]</span> }],
    ]);
    const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
    roots.push(root);
    await act(async () =>
      root.render(
        <ReactEditor editor={kernel}>
          <ReactVirtualizedPlainText
            content={longDocument()}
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
    await settle();
    const island = getBlockLocator(kernel.getLexicalEditor()!)!.editorOf('b1')!;
    island.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await act(() => {
      island.update(
        () => {
          const block = $getRoot().getFirstChild();
          const text = $isElementNode(block) ? block.getFirstDescendant() : null;
          if (!$isTextNode(text)) return;
          const selection = $createRangeSelection();
          selection.anchor.set(text.getKey(), 6, 'text');
          selection.focus.set(text.getKey(), 6, 'text');
          $setSelection(selection);
        },
        { discrete: true },
      );
    });
    await settle();

    const stringify = JSON.stringify;
    let serialized = 0;
    const touched = new Set<string>();
    vi.spyOn(JSON, 'stringify').mockImplementation(function (this: unknown, ...args) {
      const out = stringify.apply(JSON, args as Parameters<typeof JSON.stringify>);
      serialized += out?.length ?? 0;
      for (const match of out?.matchAll(/"nodeId":"(b\d+)"/g) ?? []) touched.add(match[1]);
      return out;
    });
    collect.calls = 0;
    await act(() => {
      island.update(
        () => {
          const selection = $getSelection();
          if ($isRangeSelection(selection)) selection.insertText('!');
        },
        { discrete: true },
      );
    });
    await settle();
    vi.mocked(JSON.stringify).mockRestore();

    expect(
      kernel.getLexicalEditor()!.read(() => $getRoot().getChildAtIndex(1)!.getTextContent()),
    ).toBe('Text 1!');
    // Only the edited block is serialized, however many blocks are mounted or exist.
    expect([...touched]).toEqual(['b1']);
    expect(serialized).toBeLessThan(20_000);
    // The footnote numbering does not change, and is not re-collected.
    expect(collect.calls).toBe(0);
  });
});
