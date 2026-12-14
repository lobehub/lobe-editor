import { $getRoot } from 'lexical';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import Editor from '@/editor-kernel';
import { CommonPlugin } from '@/plugins/common';
import { MarkdownPlugin } from '@/plugins/markdown';
import type { IEditor } from '@/types';

import { TablePlugin } from '../plugin';

type ROCallback = (entries: Array<{ contentRect: { width: number } }>) => void;
const callbacks = new Set<ROCallback>();
const observed = new Map<ROCallback, Element[]>();
const original = globalThis.ResizeObserver;

class FakeResizeObserver {
  constructor(private callback: ROCallback) {
    callbacks.add(callback);
    observed.set(callback, []);
  }
  disconnect() {
    callbacks.delete(this.callback);
  }
  observe(target: Element) {
    observed.get(this.callback)!.push(target);
  }
  unobserve() {}
}

const liveWrapperObservers = () =>
  [...callbacks].filter((callback) =>
    observed
      .get(callback)!
      .some((target) => target.classList.contains('editor_table_scrollable_wrapper')),
  );

const resize = (width: number) => {
  for (const callback of callbacks) callback([{ contentRect: { width } }]);
};

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

const MARKDOWN =
  '| 方案 | 语言 | 渲染方式 | 热更新 |\n| --- | --- | --- | --- |\n| React Native | TypeScript | 原生组件 | 支持 |\n| Flutter | Dart | Impeller | 不支持 |\n';

describe('table layout in the editor', () => {
  let editor: IEditor;
  let editorRoot: HTMLDivElement;

  const wrapper = () => editorRoot.querySelector<HTMLElement>('.editor_table_scrollable_wrapper')!;

  beforeEach(() => {
    callbacks.clear();
    observed.clear();
    globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
    editor = Editor.createEditor();
    editor.registerPlugins([CommonPlugin, MarkdownPlugin, TablePlugin]);
    editor.initNodeEditor();
    editorRoot = document.createElement('div');
    editorRoot.contentEditable = 'true';
    document.body.append(editorRoot);
    editor.getLexicalEditor()!.setRootElement(editorRoot);
    editor.setDocument('markdown', MARKDOWN);
  });

  afterEach(() => {
    editor.getLexicalEditor()!.setRootElement(null);
    editorRoot.remove();
    globalThis.ResizeObserver = original;
  });

  it('shows a narrow table as a labelled list', () => {
    resize(360);

    expect(wrapper().dataset.lobeTableLayout).toBe('list');
    const labels = [...wrapper().querySelectorAll<HTMLElement>('tr:nth-of-type(2) td')].map(
      (cell) => cell.dataset.lobeTableLabel,
    );
    expect(labels).toEqual(['方案', '语言', '渲染方式', '热更新']);
  });

  it('keeps the toggle across editor updates', async () => {
    resize(360);
    const lexical = editor.getLexicalEditor()!;
    lexical.update(
      () => {
        $getRoot().getFirstDescendant()?.getParent()?.selectEnd();
      },
      { discrete: true },
    );
    await Promise.resolve();

    expect(wrapper().querySelectorAll('.lobe-editor-table-layout-toggle')).toHaveLength(1);
  });

  it('updates labels after the header text changes', async () => {
    resize(360);
    editor.setDocument('markdown', MARKDOWN.replace('语言', 'Language'));
    await Promise.resolve();
    await nextFrame();
    resize(360);

    const cell = wrapper().querySelector<HTMLElement>('tr:nth-of-type(2) td:nth-child(2)')!;
    expect(cell.dataset.lobeTableLabel).toBe('Language');
  });

  it('switches to the table when the reader picks it', () => {
    resize(360);
    wrapper().querySelector<HTMLButtonElement>('[data-layout="table"]')!.click();

    expect(wrapper().dataset.lobeTableLayout).toBe('pinned');
  });

  it('destroys the controller when the table is removed', () => {
    resize(360);
    editor.setDocument('markdown', 'plain text');

    expect(liveWrapperObservers()).toHaveLength(0);
  });
});
