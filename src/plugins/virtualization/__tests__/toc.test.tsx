import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { TocPlugin } from '@/plugins/toc/plugin';
import { useToc } from '@/plugins/toc/react/useToc';
import type { IEditor } from '@/types';

import { getBlockLocator } from '../locator/registry';
import { ReactVirtualizedPlainText } from '../react';
import { installLayout, installResizeObservers } from './dom-harness';
import { documentJson, textJson } from './fixtures';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const BLOCK_HEIGHT = 100;
const VIEWPORT_HEIGHT = 600;
const HEADINGS = [0, 20, 40];

const headingJson = (id: string, text: string) => ({
  $: { properties: { nodeId: id } },
  children: [textJson(text, `${id}-t0`)],
  direction: null,
  format: '',
  indent: 0,
  tag: 'h2',
  type: 'heading',
  version: 1,
});

let layout: ReturnType<typeof installLayout>;
let roots: Root[] = [];
let toc: ReturnType<typeof useToc> | null = null;

function TocProbe({ editor }: { editor: IEditor }) {
  const result = useToc({ editor, getScrollContainer: () => layout.viewport });
  useLayoutEffect(() => {
    toc = result;
  });
  return null;
}

const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

async function render() {
  const kernel = Editor.createEditor();
  kernel.registerPlugin(TocPlugin);
  const doc = documentJson(60);
  for (const i of HEADINGS) doc.root.children[i] = headingJson(`b${i}`, `Heading ${i}`) as never;
  const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
  roots.push(root);
  await act(async () =>
    root.render(
      <ReactEditor editor={kernel}>
        <ReactVirtualizedPlainText
          content={doc}
          estimateBlockHeight={() => BLOCK_HEIGHT}
          overscan={0}
          preserveCapacity={0}
          scrollContainer={layout.viewport}
        />
        <TocProbe editor={kernel} />
      </ReactEditor>,
    ),
  );
  for (let i = 0; i < 50 && !getBlockLocator(kernel.getLexicalEditor()); i++) await settle(10);
  await settle();
  return kernel;
}

async function scrollTo(top: number) {
  await act(async () => {
    layout.viewport.scrollTop = top;
    layout.viewport.dispatchEvent(new Event('scroll'));
  });
  await settle(60);
}

beforeEach(() => {
  installResizeObservers();
  layout = installLayout({ blockHeight: BLOCK_HEIGHT, viewportHeight: VIEWPORT_HEIGHT });
});
afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  toc = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('TOC on the virtualized surface', () => {
  it('tracks the active heading from the locator when the heading is not mounted', async () => {
    const kernel = await render();
    await vi.waitFor(() =>
      expect(toc?.items.map((item) => item.title)).toEqual(HEADINGS.map((i) => `Heading ${i}`)),
    );
    const keys = toc!.items.map((item) => item.key);
    const locator = getBlockLocator(kernel.getLexicalEditor())!;

    await scrollTo(2500);
    expect(locator.element('b20')).toBeNull();
    await vi.waitFor(() => expect(toc?.activeKey).toBe(keys[1]));

    await scrollTo(4500);
    expect(locator.element('b40')).toBeNull();
    await vi.waitFor(() => expect(toc?.activeKey).toBe(keys[2]));

    await scrollTo(0);
    await vi.waitFor(() => expect(toc?.activeKey).toBe(keys[0]));
  });
});
