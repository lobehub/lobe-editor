// @vitest-environment jsdom
import { $createParagraphNode, $createTextNode, $getRoot, KEY_DOWN_COMMAND } from 'lexical';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { BlockPlugin } from '@/plugins/block/plugin';
import { IBlockMenuService } from '@/plugins/block/service';
import { CommonPlugin } from '@/plugins/common';
import type { IEditorKernel } from '@/types';

import { SlashPlugin, type SlashPluginOptions } from '.';

const flush = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

/** A range inside `root` measures at x 77; any other range (one never positioned) measures 0. */
let root: HTMLElement;
beforeEach(() => {
  Range.prototype.getBoundingClientRect = function (this: Range) {
    const inside = root?.contains(this.startContainer);
    return {
      bottom: inside ? 40 : 0,
      height: inside ? 20 : 0,
      left: inside ? 77 : 0,
      right: inside ? 78 : 0,
      top: inside ? 20 : 0,
      width: inside ? 1 : 0,
      x: inside ? 77 : 0,
      y: inside ? 20 : 0,
      toJSON: () => ({}),
    } as DOMRect;
  };
});
afterEach(() => {
  document.body.innerHTML = '';
});

function mount(config: SlashPluginOptions, empty = false) {
  const kernel = Editor.createEditor().registerPlugins([
    CommonPlugin,
    BlockPlugin,
    [SlashPlugin, config],
  ]) as unknown as IEditorKernel;
  const element = document.body.appendChild(document.createElement('div'));
  element.setAttribute('contenteditable', 'true');
  kernel.setRootElement(element, true);
  const editor = kernel.getLexicalEditor()!;
  if (!empty)
    editor.update(
      () => {
        const paragraph = $createParagraphNode().append($createTextNode('Hello'));
        $getRoot().clear().append(paragraph);
        paragraph.selectEnd();
      },
      { discrete: true },
    );
  element.focus();
  return { editor, element, kernel };
}

/** Click "Add block below" for the first block. */
function addBelow(kernel: IEditorKernel) {
  const editor = kernel.getLexicalEditor()!;
  const blockId = editor.read(() => $getRoot().getFirstChild()!.getKey());
  const context = { blockElement: editor.getElementByKey(blockId)!, blockId, editor: kernel };
  const button = kernel.requireService(IBlockMenuService)!.getActionButtons(context)[0];
  button.onClick(context);
}

describe('the slash menu opened from "Add block below"', () => {
  it('anchors at the caret, measured from a range in the editor, once the user types', async () => {
    const triggerOpen = vi.fn();
    const config = {
      slashOptions: [{ items: [{ key: 'h1', label: 'Heading 1' }], trigger: '/' }],
      triggerClose: vi.fn(),
      triggerOpen,
    };
    const { editor, element, kernel } = mount(config);
    root = element;
    addBelow(kernel);
    await flush();
    expect(triggerOpen).toHaveBeenCalledTimes(1);

    // The user types "/" in the new block.
    element.dispatchEvent(new InputEvent('beforeinput', { bubbles: true }));
    editor.dispatchCommand(KEY_DOWN_COMMAND, new KeyboardEvent('keydown', { key: '/' }));
    editor.update(
      () => {
        const block = $getRoot().getLastChild()!;
        block.selectStart();
        block.selectStart().insertText('/');
      },
      { discrete: true },
    );
    await flush();
    const rect = triggerOpen.mock.lastCall![0].getRect();
    expect(rect.left).toBe(77);
  });

  it('stays open when another editor sharing the menu (a virtualized island) updates', async () => {
    const events: string[] = [];
    const config = {
      slashOptions: [{ items: [{ key: 'h1', label: 'Heading 1' }], trigger: '/' }],
      triggerClose: () => events.push('close'),
      triggerOpen: () => events.push('open'),
    };
    const first = mount(config);
    // An island mounted for another row, which has not updated yet.
    const second = mount(config, true);
    root = first.element;
    addBelow(first.kernel);
    await flush();
    expect(events.at(-1)).toBe('open');
    // Another editor (another island of the page) updates, holding no slash query.
    second.editor.update(
      () => {
        const paragraph = $createParagraphNode().append($createTextNode('Other row'));
        $getRoot().clear().append(paragraph);
        paragraph.selectEnd();
      },
      { discrete: true },
    );
    await flush();
    expect(events.at(-1)).toBe('open');
  });

  it('does not reopen from an editor taken off the page (an island whose block was replaced)', async () => {
    const events: string[] = [];
    const config = {
      slashOptions: [{ items: [{ key: 'h1', label: 'Heading 1' }], trigger: '/' }],
      triggerClose: () => events.push('close'),
      triggerOpen: () => events.push('open'),
    };
    const { editor, element, kernel } = mount(config);
    root = element;
    element.dispatchEvent(new InputEvent('beforeinput', { bubbles: true }));
    editor.update(() => $getRoot().getFirstChild()!.selectEnd().insertText(' /'), {
      discrete: true,
    });
    await flush();
    expect(events.at(-1)).toBe('open');
    // An option was chosen (the menu closed itself) and the editor leaves the page.
    events.push('chosen');
    kernel.setRootElement(null);
    await flush();
    expect(events.slice(events.indexOf('chosen'))).not.toContain('open');
  });

  it('closes when the caret moves to another editor sharing the menu', async () => {
    const events: string[] = [];
    const config = {
      slashOptions: [{ items: [{ key: 'h1', label: 'Heading 1' }], trigger: '/' }],
      triggerClose: () => events.push('close'),
      triggerOpen: () => events.push('open'),
    };
    const first = mount(config);
    const second = mount(config);
    root = first.element;
    first.element.dispatchEvent(new InputEvent('beforeinput', { bubbles: true }));
    first.editor.update(() => $getRoot().getFirstChild()!.selectEnd().insertText(' /'), {
      discrete: true,
    });
    await flush();
    expect(events.at(-1)).toBe('open');
    // The user clicks into another block, rendered by another editor.
    first.element.dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, relatedTarget: second.element }),
    );
    await flush();
    expect(events.at(-1)).toBe('close');
  });
});
