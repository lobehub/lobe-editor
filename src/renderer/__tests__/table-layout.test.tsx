import type { SerializedEditorState } from 'lexical';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LexicalRenderer } from '../LexicalRenderer';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

type ROCallback = (entries: Array<{ contentRect: { width: number } }>) => void;
const callbacks: ROCallback[] = [];

class FakeResizeObserver {
  constructor(private callback: ROCallback) {
    callbacks.push(callback);
  }
  disconnect() {
    callbacks.splice(callbacks.indexOf(this.callback), 1);
  }
  observe() {}
  unobserve() {}
}

const text = (value: string) => ({
  children: [
    { detail: 0, format: 0, mode: 'normal', style: '', text: value, type: 'text', version: 1 },
  ],
  direction: 'ltr',
  format: '',
  indent: 0,
  textFormat: 0,
  textStyle: '',
  type: 'paragraph',
  version: 1,
});

const cell = (value: string, headerState = 0) => ({
  backgroundColor: null,
  children: [text(value)],
  colSpan: 1,
  direction: 'ltr',
  format: '',
  headerState,
  indent: 0,
  rowSpan: 1,
  type: 'tablecell',
  version: 1,
});

const row = (values: string[], headerState = 0) => ({
  children: values.map((value) => cell(value, headerState)),
  direction: 'ltr',
  format: '',
  indent: 0,
  type: 'tablerow',
  version: 1,
});

const value = {
  root: {
    children: [
      {
        children: [
          row(['方案', '语言', '渲染方式', '热更新'], 1),
          row(['React Native', 'TypeScript', '原生组件', '支持']),
          row(['Flutter', 'Dart', 'Impeller', '不支持']),
        ],
        direction: 'ltr',
        format: '',
        indent: 0,
        type: 'table',
        version: 1,
      },
    ],
    direction: 'ltr',
    format: '',
    indent: 0,
    type: 'root',
    version: 1,
  },
} as unknown as SerializedEditorState;

describe('LexicalRenderer table layout', () => {
  let host: HTMLDivElement;
  let root: Root;
  const original = globalThis.ResizeObserver;

  beforeEach(() => {
    globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    globalThis.ResizeObserver = original;
  });

  it('renders a list with labels in a narrow container', async () => {
    await act(async () => {
      root.render(<LexicalRenderer value={value} />);
    });
    act(() => {
      for (const callback of [...callbacks]) callback([{ contentRect: { width: 360 } }]);
    });

    const wrapper = host.querySelector<HTMLElement>('.editor_table_scrollable_wrapper')!;
    expect(wrapper.dataset.lobeTableLayout).toBe('list');
    const labels = [...host.querySelectorAll<HTMLElement>('tr:nth-child(2) td')].map(
      (td) => td.dataset.lobeTableLabel,
    );
    expect(labels).toEqual(['方案', '语言', '渲染方式', '热更新']);
    expect(host.querySelector('.lobe-editor-table-layout-toggle')).not.toBeNull();
  });

  it('keeps the table in a wide container', async () => {
    await act(async () => {
      root.render(<LexicalRenderer value={value} />);
    });
    act(() => {
      for (const callback of [...callbacks]) callback([{ contentRect: { width: 800 } }]);
    });

    const wrapper = host.querySelector<HTMLElement>('.editor_table_scrollable_wrapper')!;
    expect(wrapper.dataset.lobeTableLayout).toBe('table');
  });

  it('server-renders the plain table', () => {
    const html = renderToStaticMarkup(<LexicalRenderer value={value} />);
    expect(html).toContain('editor_table_scrollable_wrapper');
    expect(html).not.toContain('data-lobe-table-layout');
  });
});
