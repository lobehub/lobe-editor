import { MotionProvider } from '@lobehub/ui';
import { motion } from 'motion/react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import type { IEditor } from '@/types';

import { getBlockLocator } from '../locator/registry';
import { ReactDocumentFindPlugin, ReactVirtualizedPlainText } from '../react';
import { installLayout, installResizeObservers } from './dom-harness';
import { documentJson } from './fixtures';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const BLOCKS = 60;
const BLOCK_HEIGHT = 100;

class FakeHighlight {
  priority = 0;
  ranges: Range[];
  constructor(...ranges: Range[]) {
    this.ranges = ranges;
  }
}
const highlights = new Map<string, FakeHighlight>();

let layout: ReturnType<typeof installLayout>;
let root: Root | null = null;

const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

async function render() {
  const kernel: IEditor = Editor.createEditor();
  const doc = documentJson(BLOCKS, { 3: ['a needle here'], 50: ['another needle'] });
  root = createRoot(layout.viewport.appendChild(document.createElement('div')));
  await act(async () =>
    root!.render(
      <MotionProvider motion={motion}>
        <ReactEditor editor={kernel}>
          <ReactVirtualizedPlainText
            content={doc}
            estimateBlockHeight={() => BLOCK_HEIGHT}
            overscan={0}
            preserveCapacity={0}
            scrollContainer={layout.viewport}
          />
          <ReactDocumentFindPlugin container={{ current: layout.viewport }} settleMs={0} />
        </ReactEditor>
      </MotionProvider>,
    ),
  );
  for (let i = 0; i < 50 && !getBlockLocator(kernel.getLexicalEditor()); i++) await settle(10);
  await settle();
}

/** Presses Ctrl+F (jsdom is not a Mac) on `target`; returns whether the page's find was stopped. */
async function pressFind(target: Element) {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    ctrlKey: true,
    key: 'f',
  });
  await act(async () => {
    target.dispatchEvent(event);
  });
  await settle();
  return event.defaultPrevented;
}

const bar = () => document.querySelector('[role="search"]');
const input = () => bar()?.querySelector('input') ?? null;
const status = () => bar()?.querySelector('[aria-live]')?.textContent ?? '';

async function type(value: string) {
  const field = input()!;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle();
}

async function key(name: string, init: KeyboardEventInit = {}) {
  await act(async () => {
    input()!.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: name, ...init }),
    );
  });
  await settle();
}

beforeEach(() => {
  highlights.clear();
  installResizeObservers();
  layout = installLayout({ blockHeight: BLOCK_HEIGHT, viewportHeight: 600 });
  vi.stubGlobal('Highlight', FakeHighlight);
  vi.stubGlobal('CSS', { ...globalThis.CSS, highlights });
  if (!Range.prototype.getBoundingClientRect)
    Range.prototype.getBoundingClientRect = () => layout.rect(0, 0);
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
  if (!HTMLElement.prototype.scrollBy) HTMLElement.prototype.scrollBy = () => {};
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('ReactDocumentFindPlugin', () => {
  it('takes Mod+F inside the document and opens its own find bar, focused', async () => {
    await render();
    expect(bar()).toBeNull();
    const block = layout.viewport.querySelector('[contenteditable] > *')!;
    expect(await pressFind(block)).toBe(true);
    expect(bar()).not.toBeNull();
    expect(document.activeElement).toBe(input());
  });

  it('takes Mod+F when nothing on the page has focus', async () => {
    await render();
    expect(await pressFind(document.body)).toBe(true);
    expect(bar()).not.toBeNull();
  });

  it('leaves Mod+F to the page when focus is in a field outside the document', async () => {
    await render();
    const outside = document.body.appendChild(document.createElement('input'));
    expect(await pressFind(outside)).toBe(false);
    expect(bar()).toBeNull();
  });

  it('counts matches in blocks that are not mounted and steps with Enter and Shift+Enter', async () => {
    await render();
    await pressFind(document.body);
    await type('needle');
    await vi.waitFor(() => expect(status()).toBe('1/2'));
    await key('Enter');
    await vi.waitFor(() => expect(status()).toBe('2/2'));
    await key('Enter', { shiftKey: true });
    await vi.waitFor(() => expect(status()).toBe('1/2'));
  });

  it('says so when nothing matches', async () => {
    await render();
    await pressFind(document.body);
    await type('absent');
    await vi.waitFor(() => expect(status()).toBe('No results'));
  });

  it('closes on Escape, clearing the highlights, and keeps the query for the next Mod+F', async () => {
    await render();
    await pressFind(document.body);
    await type('needle');
    await vi.waitFor(() => expect(status()).toBe('1/2'));
    await key('Escape');
    expect(bar()).toBeNull();
    expect(highlights.get('lobe-editor-find')).toBeUndefined();
    await pressFind(document.body);
    expect(input()!.value).toBe('needle');
    await vi.waitFor(() => expect(status()).toBe('1/2'));
  });
});
