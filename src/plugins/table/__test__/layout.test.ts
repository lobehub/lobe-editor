import { $isTableCellNode, $isTableNode, $isTableRowNode } from '@lexical/table';
import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_UP_COMMAND,
} from 'lexical';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import Editor from '@/editor-kernel';
import { CommonPlugin } from '@/plugins/common';
import { MarkdownPlugin } from '@/plugins/markdown';
import type { IEditor } from '@/types';

import { TablePlugin } from '../plugin';
import { $handleListLayoutArrow } from '../plugin/layout';

Range.prototype.getBoundingClientRect ??= () => new DOMRect();
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;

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

  describe('arrow keys in list layout', () => {
    const rects = (selection: Partial<DOMRect>, edge: Partial<DOMRect>) => {
      const rect = (value: Partial<DOMRect>) => () => ({ ...new DOMRect(), ...value }) as DOMRect;
      Range.prototype.getBoundingClientRect = rect(selection);
      Element.prototype.getBoundingClientRect = rect(edge);
    };
    const originalRange = Range.prototype.getBoundingClientRect;
    const originalElement = Element.prototype.getBoundingClientRect;

    afterEach(() => {
      Range.prototype.getBoundingClientRect = originalRange;
      Element.prototype.getBoundingClientRect = originalElement;
    });

    const caretIn = (row: number, column: number, edge: 'end' | 'start') => {
      const lexical = editor.getLexicalEditor()!;
      editorRoot.tabIndex = 0;
      editorRoot.focus();
      lexical.update(
        () => {
          const table = $getRoot().getChildren().find($isTableNode)!;
          const cell = (table.getChildAtIndex(row) as any)!.getChildAtIndex(column);
          if ($isTableCellNode(cell)) {
            if (edge === 'end') cell.selectEnd();
            else cell.selectStart();
          }
        },
        { discrete: true },
      );
    };

    const caretCell = () =>
      editor
        .getLexicalEditor()!
        .getEditorState()
        .read(() => {
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) return null;
          let node: any = selection.anchor.getNode();
          while (node && !$isTableCellNode(node)) node = node.getParent();
          const row = node.getParent();
          return [
            $isTableRowNode(row) ? row.getIndexWithinParent() : -1,
            node.getIndexWithinParent(),
          ];
        });

    const press = (command: typeof KEY_ARROW_DOWN_COMMAND) => {
      const event = new KeyboardEvent('keydown');
      editor.getLexicalEditor()!.update(
        () => {
          editor.getLexicalEditor()!.dispatchCommand(command, event);
        },
        { discrete: true },
      );
      return event;
    };

    it('moves down to the next field of the same entry', () => {
      resize(360);
      caretIn(1, 1, 'end');
      rects({ bottom: 20, height: 10, top: 10 }, { bottom: 20, top: 0 });

      press(KEY_ARROW_DOWN_COMMAND);

      expect(caretCell()).toEqual([1, 2]);
    });

    it('moves from the last field to the next entry title', () => {
      resize(360);
      caretIn(1, 3, 'end');
      rects({ bottom: 20, height: 10, top: 10 }, { bottom: 20, top: 0 });

      press(KEY_ARROW_DOWN_COMMAND);

      expect(caretCell()).toEqual([2, 0]);
    });

    it('moves up from an entry title to the previous entry last field', () => {
      resize(360);
      caretIn(2, 0, 'start');
      rects({ bottom: 20, height: 10, top: 10 }, { bottom: 30, top: 10 });

      press(KEY_ARROW_UP_COMMAND);

      expect(caretCell()).toEqual([1, 3]);
    });

    it('leaves arrow keys to Lexical in table layout', () => {
      resize(900);
      caretIn(1, 1, 'end');
      rects({ bottom: 20, height: 10, top: 10 }, { bottom: 20, top: 0 });

      const handled = editor
        .getLexicalEditor()!
        .read(() =>
          $handleListLayoutArrow(editor.getLexicalEditor()!, new KeyboardEvent('keydown'), 'down'),
        );

      expect(handled).toBe(false);
    });

    it('ignores arrow keys with Shift', () => {
      resize(360);
      caretIn(1, 3, 'end');
      rects({ bottom: 20, height: 10, top: 10 }, { bottom: 20, top: 0 });

      const handled = editor
        .getLexicalEditor()!
        .read(() =>
          $handleListLayoutArrow(
            editor.getLexicalEditor()!,
            new KeyboardEvent('keydown', { shiftKey: true }),
            'down',
          ),
        );

      expect(handled).toBe(false);
    });

    it('stays inside the cell when the caret is not on its edge line', () => {
      resize(360);
      caretIn(1, 3, 'end');
      rects({ bottom: 20, height: 10, top: 10 }, { bottom: 60, top: 0 });

      const handled = editor
        .getLexicalEditor()!
        .read(() =>
          $handleListLayoutArrow(editor.getLexicalEditor()!, new KeyboardEvent('keydown'), 'down'),
        );

      expect(handled).toBe(false);
    });
  });

  it('destroys the controller when the table is removed', () => {
    resize(360);
    editor.setDocument('markdown', 'plain text');

    expect(liveWrapperObservers()).toHaveLength(0);
  });
});
