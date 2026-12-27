import {
  $createRangeSelection,
  $getEditor,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  ElementNode,
  type LexicalEditor,
  RootNode,
} from 'lexical';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { LitexmlPlugin } from '@/plugins/litexml/plugin';
import type { IEditor } from '@/types';

import { getBlockLocator } from '../locator/registry';
import { ReactVirtualizedPlainText } from '../react';
import { installLayout, installResizeObservers } from './dom-harness';
import { paragraphJson } from './fixtures';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let layout: ReturnType<typeof installLayout>;
let roots: Root[] = [];
const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

const headingJson = (id: string, text: string) => ({
  ...paragraphJson(id, text),
  tag: 'h2',
  type: 'heading',
});

/** `count` blocks: paragraphs, with a heading every tenth block. */
const documentOf = (count: number) => ({
  root: {
    children: Array.from({ length: count }, (_, i) =>
      i % 10 === 0 ? headingJson(`b${i}`, `Section ${i}`) : paragraphJson(`b${i}`, `Text ${i}`),
    ),
    direction: null,
    format: '',
    indent: 0,
    type: 'root',
    version: 1,
  },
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
});

/**
 * Lookups in the document editor's node maps while `run` runs: every node a Lexical walk
 * visits is looked up there (children, siblings, `getLatest`). Listing the root's children is
 * counted apart: Lexical itself lists them once per transform pass of every update (its
 * ElementNode `$transform` checks the root holds no inline node), a walk over the top-level
 * blocks only, which no code here can avoid; anything else that walks the document shows up in
 * `visits`.
 */
const activeEditor = () => {
  try {
    return $getEditor();
  } catch {
    return null;
  }
};

async function countVisits(master: LexicalEditor, run: () => Promise<void>) {
  const maps = new WeakSet<object>([master.getEditorState()._nodeMap]);
  // A large document's node map is Lexical's copy-on-write map, not a Map.
  const prototype = Object.getPrototypeOf(master.getEditorState()._nodeMap) as {
    get: (key: string) => unknown;
  };
  const get = prototype.get;
  let visits = 0;
  let rootListings = 0;
  let listing = 0;
  prototype.get = function (this: object, key: string) {
    if (
      maps.has(this) ||
      this === master.getEditorState()._nodeMap ||
      this === master._pendingEditorState?._nodeMap
    ) {
      maps.add(this);
      if (!listing) visits++;
    }
    return get.call(this, key);
  };
  const getChildren = ElementNode.prototype.getChildren;
  Object.defineProperty(RootNode.prototype, 'getChildren', {
    configurable: true,
    value(this: RootNode) {
      if (activeEditor() !== master) return getChildren.call(this);
      rootListings++;
      listing++;
      try {
        return getChildren.call(this);
      } finally {
        listing--;
      }
    },
  });
  try {
    await run();
  } finally {
    prototype.get = get;
    Reflect.deleteProperty(RootNode.prototype, 'getChildren');
  }
  return { rootListings, visits };
}

/** Mounts a virtualized page of `blocks` blocks and types five characters into block 1. */
async function keystrokeVisits(blocks: number) {
  const kernel: IEditor = Editor.createEditor().registerPlugins([LitexmlPlugin]);
  const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
  roots.push(root);
  await act(async () =>
    root.render(
      <ReactEditor editor={kernel}>
        <ReactVirtualizedPlainText
          content={documentOf(blocks)}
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
  const master = kernel.getLexicalEditor()!;
  // A page that shows a placeholder listens to its text.
  const texts: string[] = [];
  master.registerTextContentListener((text) => texts.push(text));
  const island = getBlockLocator(master)!.editorOf('b1')!;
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
  const type = (char: string) =>
    act(() => {
      island.update(
        () => {
          const selection = $getSelection();
          if ($isRangeSelection(selection)) selection.insertText(char);
        },
        { discrete: true },
      );
    });
  await type('!');
  await settle();
  const visits = await countVisits(master, async () => {
    for (const char of 'abcde') {
      await type(char);
      await settle(5);
    }
  });
  expect(master.getEditorState().read(() => $getRoot().getChildAtIndex(1)!.getTextContent())).toBe(
    'Text 1!abcde',
  );
  // The listener still hears every change, with the whole document's text.
  expect(texts.at(-1)).toBe(master.getEditorState().read(() => $getRoot().getTextContent()));
  expect(texts.at(-1)).toContain('Text 1!abcde');
  return visits;
}

describe('the work of a keystroke on a long virtualized page', () => {
  const visits: Array<{ rootListings: number; visits: number }> = [];
  it('types on a page of 600 blocks', async () => {
    visits.push(await keystrokeVisits(600));
  });
  it('types on a page of 4800 blocks', { timeout: 30_000 }, async () => {
    visits.push(await keystrokeVisits(4800));
  });
  it('visits the same nodes per keystroke at either size', () => {
    const [small, large] = visits;
    expect(small.visits).toBeGreaterThan(0);
    // Eight times the blocks: no more nodes visited per keystroke.
    expect(large.visits).toBeLessThan(small.visits * 1.2 + 200);
    // Lexical's own listing of the top-level blocks, a fixed number of times per keystroke.
    expect(large.rootListings).toBe(small.rootListings);
    expect(large.rootListings).toBeLessThanOrEqual(5 * 2);
  });
});
