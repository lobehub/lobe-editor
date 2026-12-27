import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import type { IEditor } from '@/types';

import { ReactVirtualizedPlainText } from '../react';
import { installResizeObservers } from './dom-harness';
import { documentJson } from './fixtures';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/**
 * A page can mount its editor inside a `display: none` host (behind a preview) and show it later.
 * Layout is simulated: a box under display:none has no size; every other block is 40px tall and
 * the scroll pane shows 60px.
 */
const hasNoBox = (element: Element | null) => {
  for (let node = element as HTMLElement | null; node; node = node.parentElement)
    if (node.style?.display === 'none') return true;
  return false;
};

let roots: Root[] = [];
let observers: ReturnType<typeof installResizeObservers>;
const settle = (ms = 50) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

beforeEach(() => {
  observers = installResizeObservers();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const size = hasNoBox(this) ? 0 : 40;
    return {
      bottom: size,
      height: size,
      left: 0,
      right: size ? 720 : 0,
      toJSON: () => ({}),
      top: 0,
      width: size ? 720 : 0,
      x: 0,
      y: 0,
    } as DOMRect;
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return hasNoBox(this) ? 0 : 720;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.dataset.testid === 'scroll-pane') return 60;
    return hasNoBox(this) ? 0 : 40;
  });
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a virtualized surface without a layout box', () => {
  it('waits to be shown instead of laying out its rows without end', async () => {
    const errors: unknown[] = [];
    vi.spyOn(console, 'error').mockImplementation((error: unknown) => {
      errors.push(error);
    });
    const pane = document.body.appendChild(document.createElement('div'));
    pane.dataset.testid = 'scroll-pane';
    pane.style.overflowY = 'auto';
    const host = pane.appendChild(document.createElement('div'));
    host.style.display = 'none';
    const kernel: IEditor = Editor.createEditor();
    const root = createRoot(host);
    roots.push(root);
    await act(async () =>
      root.render(
        <ReactEditor editor={kernel}>
          <ReactVirtualizedPlainText content={documentJson(300)} scrollContainer={pane} />
        </ReactEditor>,
      ),
    );
    await settle();
    expect(errors.map(String).join('\n')).not.toMatch(/Maximum update depth/);
    expect(document.querySelectorAll('[data-virtual-editor-slot]').length).toBeLessThan(20);

    // Shown: the rows are measured and the ones near the viewport mounted.
    host.style.display = '';
    await act(async () => observers.resizeAll());
    await settle();
    expect(errors.map(String).join('\n')).not.toMatch(/Maximum update depth/);
    const mounted = document.querySelectorAll('[data-virtual-editor-slot]').length;
    expect(mounted).toBeGreaterThan(0);
    expect(mounted).toBeLessThan(20);
    expect(document.querySelector('[data-virtual-editor-content]')?.textContent).toContain(
      'Text 0',
    );
  });
});
