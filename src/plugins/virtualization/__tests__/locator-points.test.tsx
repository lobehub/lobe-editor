import { $getRoot, $isElementNode } from 'lexical';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { ReactEditorContent, ReactPlainText } from '@/plugins/common/react';
import type { IEditor } from '@/types';

import { getBlockLocator } from '../locator/registry';
import { ReactBlockLocatorPlugin, ReactVirtualizedPlainText } from '../react';
import { installLayout, installResizeObservers } from './dom-harness';
import { documentJson } from './fixtures';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let layout: ReturnType<typeof installLayout>;
let roots: Root[] = [];
const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

const doc = () => documentJson(60, { 1: ['Hello ', { format: 1, text: 'bold' }, ' world'] });

async function render(virtual: boolean) {
  const kernel: IEditor = Editor.createEditor();
  const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
  roots.push(root);
  await act(async () =>
    root.render(
      <ReactEditor editor={kernel}>
        {virtual ? (
          <ReactVirtualizedPlainText
            content={doc()}
            estimateBlockHeight={() => 100}
            overscan={0}
            preserveCapacity={0}
            scrollContainer={layout.viewport}
          />
        ) : (
          <>
            <ReactPlainText editable={false}>
              <ReactEditorContent content={doc()} type="json" />
            </ReactPlainText>
            <ReactBlockLocatorPlugin />
          </>
        )}
      </ReactEditor>,
    ),
  );
  for (let i = 0; i < 50 && !getBlockLocator(kernel.getLexicalEditor()); i++) await settle(10);
  await settle();
  // The page editor loads stored documents with their node ids, the addresses used here.
  if (!virtual) {
    await act(() => kernel.setDocument('json', doc(), { keepId: true }));
    await settle();
  }
  const master = kernel.getLexicalEditor()!;
  return { locator: getBlockLocator(master)!, master };
}

/** The key of text node `child` of top-level block `index` in the document editor. */
const textKey = (master: ReturnType<IEditor['getLexicalEditor']>, index: number, child = 0) =>
  master!.read(() => {
    const block = $getRoot().getChildAtIndex(index);
    return $isElementNode(block) ? block.getChildAtIndex(child)!.getKey() : '';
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
  vi.unstubAllGlobals();
});

describe.each([
  ['virtualized', true],
  ['standard', false],
])('block locator text offsets and ranges (%s)', (_name, virtual) => {
  it('reads block text and turns document points into block text offsets', async () => {
    const { locator, master } = await render(virtual);
    expect(locator.text('b1')).toBe('Hello bold world');
    expect(locator.text('b50')).toBe('Text 50');
    expect(locator.text('missing')).toBeNull();
    // Offset 2 in the bold run is character 8 of the block.
    expect(locator.textOffset({ key: textKey(master, 1, 1), offset: 2, type: 'text' })).toEqual({
      blockId: 'b1',
      offset: 8,
    });
    expect(locator.textOffset({ key: textKey(master, 50), offset: 4, type: 'text' })).toEqual({
      blockId: 'b50',
      offset: 4,
    });
  });

  it('gives DOM ranges over block text, in the editor that renders the block', async () => {
    const { locator, master } = await render(virtual);
    const range = locator.textRange('b1', 6, 16)!;
    expect(range.range.toString()).toBe('bold world');
    expect(range.editor).toBe(locator.editorOf('b1'));
    expect(locator.container?.contains(range.range.startContainer)).toBe(true);
    const caret = locator.domRange({ key: textKey(master, 2), offset: 3, type: 'text' })!;
    expect(caret.range.collapsed).toBe(true);
    expect(caret.range.startOffset).toBe(3);
    if (virtual) {
      // Not mounted: no range until it is revealed.
      expect(locator.textRange('b50', 0, 4)).toBeNull();
      await act(async () => {
        await locator.reveal('b50');
      });
      expect(locator.textRange('b50', 0, 4)?.range.toString()).toBe('Text');
    }
  });
});
