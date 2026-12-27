import {
  $createRangeSelection,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isTextNode,
  $setSelection,
  type LexicalEditor,
} from 'lexical';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import {
  FOOTNOTE_JUMP_TO_DEFINITION_COMMAND,
  FOOTNOTE_JUMP_TO_REFERENCE_COMMAND,
  INSERT_FOOTNOTE_COMMAND,
} from '@/plugins/footnote/command';
import { FootnotePlugin } from '@/plugins/footnote/plugin';
import { IFootnoteService } from '@/plugins/footnote/service';
import type { IEditor, IEditorKernel } from '@/types';

import type { EditorRecycler } from '../core/recycler';
import { getBlockLocator } from '../locator/registry';
import { ReactVirtualizedPlainText } from '../react';
import { installLayout, installResizeObservers } from './dom-harness';
import { documentJson, paragraphJson } from './fixtures';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let layout: ReturnType<typeof installLayout>;
let roots: Root[] = [];
const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

const reference = (identifier: string) => ({ identifier, type: 'footnote', version: 1 });
const withReference = (id: string, identifier: string) => {
  const paragraph = paragraphJson(id, `Cites ${identifier}`);
  (paragraph.children as unknown[]).push(reference(identifier));
  return paragraph;
};
const definition = (identifier: string) => ({
  children: [{ ...paragraphJson(`d-${identifier}`, `Note ${identifier}`), $: undefined }],
  direction: null,
  format: '',
  identifier,
  indent: 0,
  type: 'footnote-definition',
  version: 1,
});

/** References b then a in two blocks, the definitions in a section block of their own. */
const content = (count = 10, at = 3) => {
  const doc = documentJson(count);
  const children = doc.root.children as unknown[];
  children[1] = withReference('b1', 'b');
  children[2] = withReference('b2', 'a');
  children[at] = {
    $: { properties: { nodeId: 'notes' } },
    children: [definition('b'), definition('a')],
    direction: null,
    format: '',
    indent: 0,
    type: 'footnote-section',
    version: 1,
  };
  return doc;
};

async function render(count = 10, at = 3, editable = true) {
  const kernel: IEditor = Editor.createEditor().registerPlugins([
    [
      FootnotePlugin,
      { decorator: (node: { __identifier: string }) => <span>[{node.__identifier}]</span> },
    ],
  ]);
  const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
  roots.push(root);
  await act(async () =>
    root.render(
      <ReactEditor editor={kernel}>
        <ReactVirtualizedPlainText
          content={content(count, at)}
          editable={editable}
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
  const canvas = document.querySelector('[data-virtual-editor]') as HTMLElement & {
    virtualEditor: EditorRecycler;
  };
  const islandOf = (id: string) =>
    [...canvas.virtualEditor.islands.values()].find((island) => island.ids.includes(id))!;
  return {
    controller: canvas.virtualEditor,
    islandOf,
    kernel,
    locator: getBlockLocator(kernel.getLexicalEditor()!)!,
  };
}

beforeEach(() => {
  installResizeObservers();
  layout = installLayout({ blockHeight: 100, viewportHeight: 600 });
  // Lexical measures the caret after a DOM selection update; jsdom ranges have no layout.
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

describe('footnotes on the virtualized surface', () => {
  it('numbers definitions by their first reference in the whole document', async () => {
    const { locator } = await render();
    const labels = [
      ...locator.element('notes')!.querySelectorAll<HTMLElement>('[data-footnote-label="true"]'),
    ].map((label) => label.textContent);
    expect(labels).toEqual(['1.', '2.']);
    const orphans = [
      ...locator.element('notes')!.querySelectorAll<HTMLElement>('[data-footnote-definition]'),
    ].map((element) => element.dataset.footnoteOrphan);
    expect(orphans).toEqual(['false', 'false']);
  });

  it('gives references in every island the document numbers', async () => {
    const { islandOf } = await render();
    const numbers = (id: string) =>
      (islandOf(id).kernel as IEditorKernel).requireService(IFootnoteService)!.getSnapshot()
        .numbers;
    expect(numbers('b1')).toEqual({ a: 2, b: 1 });
    expect(numbers('b2')).toEqual({ a: 2, b: 1 });
    expect(numbers('notes')).toEqual({ a: 2, b: 1 });
  });

  it('shows a reference as defined when its definition is in another block', async () => {
    const { islandOf } = await render();
    const definitions = (islandOf('b1').kernel as IEditorKernel)
      .requireService(IFootnoteService)!
      .getSnapshot().definitions;
    expect(definitions.b).toBe('Note b');
  });

  it('renumbers mounted blocks when a reference is added elsewhere', async () => {
    const { islandOf, locator } = await render();
    const island = islandOf('b1').kernel as IEditorKernel;
    await act(() => {
      island.setDocument(
        'json',
        {
          root: {
            children: [withReference('b1', 'a')],
            direction: null,
            format: '',
            indent: 0,
            type: 'root',
            version: 1,
          },
        },
        { keepId: true },
      );
    });
    await settle();
    const labels = [
      ...locator.element('notes')!.querySelectorAll<HTMLElement>('[data-footnote-label="true"]'),
    ].map((label) => label.textContent);
    // The document editor moved definition a, now cited first, to the front.
    expect(labels).toEqual(['1.', '']);
    expect(
      (islandOf('b2').kernel as IEditorKernel).requireService(IFootnoteService)!.getSnapshot()
        .numbers,
    ).toEqual({ a: 1 });
  });

  describe('jumping and inserting from an island', () => {
    const json = (kernel: IEditor) =>
      JSON.stringify(kernel.getLexicalEditor()!.getEditorState().toJSON());
    const selectionIn = (editor: LexicalEditor | null) =>
      editor?.read(() => $getSelection()?.getNodes()[0]?.getTextContent() ?? null) ?? null;

    it('jumps to a definition far below without changing the document', async () => {
      const { kernel, locator } = await render(60, 50);
      const before = json(kernel);
      const island = locator.editorOf('b1')!;
      island.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      await act(() => {
        island.dispatchCommand(FOOTNOTE_JUMP_TO_DEFINITION_COMMAND, 'b');
      });
      await settle(80);
      expect(json(kernel)).toBe(before);
      // The section is mounted, with the caret in the definition.
      expect(selectionIn(locator.editorOf('notes'))).toBe('Note b');
    });

    it('scrolls a read-only page to the definition', async () => {
      const { kernel, locator } = await render(60, 50, false);
      const before = json(kernel);
      await act(() => {
        locator.editorOf('b1')!.dispatchCommand(FOOTNOTE_JUMP_TO_DEFINITION_COMMAND, 'b');
      });
      await settle(80);
      expect(json(kernel)).toBe(before);
      expect(locator.element('notes')).not.toBeNull();
    });

    it('jumps back to the reference', async () => {
      const { kernel, locator } = await render(60, 50);
      const before = json(kernel);
      await act(async () => {
        await locator.reveal('notes');
      });
      await settle(80);
      const notes = locator.editorOf('notes')!;
      notes.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      await act(() => {
        notes.dispatchCommand(FOOTNOTE_JUMP_TO_REFERENCE_COMMAND, 'a');
      });
      await settle(80);
      expect(json(kernel)).toBe(before);
      expect(locator.editorOf('b2')?.read(() => $getSelection() !== null)).toBe(true);
    });

    it('inserts a footnote into the one section of the document', async () => {
      const { kernel, locator } = await render(60, 50);
      const island = locator.editorOf('b4')!;
      island.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      await act(() => {
        island.update(
          () => {
            const block = $getRoot().getFirstChild();
            const text = $isElementNode(block) ? block.getFirstDescendant() : null;
            if (!$isTextNode(text)) return;
            const selection = $createRangeSelection();
            selection.anchor.set(text.getKey(), 4, 'text');
            selection.focus.set(text.getKey(), 4, 'text');
            $setSelection(selection);
          },
          { discrete: true },
        );
      });
      await act(() => {
        island.dispatchCommand(INSERT_FOOTNOTE_COMMAND, undefined);
      });
      await settle(80);
      const children = kernel.getLexicalEditor()!.getEditorState().toJSON().root.children as any[];
      expect(children.filter((child) => child.type === 'footnote-section')).toHaveLength(1);
      const section = children.find((child) => child.type === 'footnote-section');
      expect(section.children.map((child: any) => child.identifier)).toHaveLength(3);
      expect(JSON.stringify(children[4])).toContain('"type":"footnote"');
      expect(children).toHaveLength(60);
      // The section stays where it was; the definition goes into it.
      expect(children.findIndex((child) => child.type === 'footnote-section')).toBe(50);
    });
  });
});
