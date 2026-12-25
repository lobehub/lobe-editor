import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import { FOOTNOTE_JUMP_TO_DEFINITION_COMMAND } from '@/plugins/footnote/command';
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

/** References b then a in two blocks, the definitions in a section block at `notesAt`. */
const content = (notesAt: number) => {
  const doc = documentJson(40);
  const children = doc.root.children as unknown[];
  children[1] = withReference('b1', 'b');
  children[2] = withReference('b2', 'a');
  children[notesAt] = {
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

async function render(notesAt = 3) {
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
          content={content(notesAt)}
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
  return { islandOf, kernel, locator: getBlockLocator(kernel.getLexicalEditor()!)! };
}

beforeEach(() => {
  installResizeObservers();
  layout = installLayout({ blockHeight: 100, viewportHeight: 600 });
});
afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('footnotes on the read-only virtualized surface', () => {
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

  it('numbers definitions by their first reference in the whole document', async () => {
    const { locator } = await render();
    const labels = [
      ...locator.element('notes')!.querySelectorAll<HTMLElement>('[data-footnote-label="true"]'),
    ].map((label) => label.textContent);
    expect(labels).toEqual(['1.', '2.']);
  });

  it('scrolls to a definition outside the mounted rows, leaving the document as it is', async () => {
    const { islandOf, kernel } = await render(30);
    const before = JSON.stringify(kernel.getLexicalEditor()!.getEditorState().toJSON());
    const island = islandOf('b1').kernel.getLexicalEditor()!;
    await act(() => {
      island.dispatchCommand(FOOTNOTE_JUMP_TO_DEFINITION_COMMAND, 'b');
    });
    await settle();
    expect(layout.viewport.scrollTop).toBeGreaterThanOrEqual(2500);
    expect(JSON.stringify(kernel.getLexicalEditor()!.getEditorState().toJSON())).toBe(before);
  });
});
