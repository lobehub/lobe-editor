import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  type ElementNode,
  type TextNode,
} from 'lexical';
import { afterEach, describe, expect, it, vi } from 'vitest';

import Editor from '@/editor-kernel';
import { CommonPlugin } from '@/plugins/common';
import { $getNodeId, $setNodeId } from '@/plugins/common/node/node-id';
import { MarkdownPlugin } from '@/plugins/markdown';
import type { IEditor } from '@/types';

const passes = vi.hoisted(() => ({ count: 0 }));
vi.mock('@/plugins/common/node/node-id', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/plugins/common/node/node-id')>();
  return {
    ...actual,
    $normalizeNodeIds: (...args: Parameters<typeof actual.$normalizeNodeIds>) => {
      passes.count++;
      return actual.$normalizeNodeIds(...args);
    },
  };
});

const paragraph = (id: string, text: string) => ({
  $: { properties: { nodeId: id } },
  children: [
    {
      $: { properties: { nodeId: `${id}-t` } },
      detail: 0,
      format: 0,
      mode: 'normal',
      style: '',
      text,
      type: 'text',
      version: 1,
    },
  ],
  direction: null,
  format: '',
  indent: 0,
  textFormat: 0,
  textStyle: '',
  type: 'paragraph',
  version: 1,
});

const editors: IEditor[] = [];
function load() {
  const editor = Editor.createEditor().registerPlugins([CommonPlugin, MarkdownPlugin]);
  editor.initNodeEditor();
  editor.setDocument(
    'json',
    {
      root: {
        children: [paragraph('a', 'Alpha'), paragraph('b', 'Beta'), paragraph('c', 'Gamma')],
        direction: null,
        format: '',
        indent: 0,
        type: 'root',
        version: 1,
      },
    },
    { keepId: true },
  );
  editors.push(editor);
  const lexical = editor.getLexicalEditor()!;
  // One edit, so the state is one the transform normalized.
  lexical.update(() => ($getRoot().getFirstChild() as ElementNode).markDirty(), { discrete: true });
  return lexical;
}

const textOf = (block: number) =>
  ($getRoot().getChildAtIndex(block) as ElementNode).getFirstChild() as TextNode;
const ids = (lexical: ReturnType<typeof load>) =>
  lexical.getEditorState().read(() => {
    const all: string[] = [];
    const visit = (node: ElementNode) =>
      node.getChildren().forEach((child) => {
        all.push($getNodeId(child) ?? '');
        if ('getChildren' in child) visit(child as ElementNode);
      });
    visit($getRoot());
    return all;
  });

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

describe('node id normalization on each update', () => {
  it('skips the whole-document pass when the update kept every identity (typing)', () => {
    const lexical = load();
    passes.count = 0;
    lexical.update(() => textOf(1).setTextContent('Beta!'), { discrete: true });
    lexical.update(() => textOf(1).setTextContent('Beta!!'), { discrete: true });
    expect(passes.count).toBe(0);
    expect(ids(lexical)).toEqual(['a', 'a-t', 'b', 'b-t', 'c', 'c-t']);
  });

  it('repairs a duplicate id written into a block, keeping the previous owner', () => {
    const lexical = load();
    passes.count = 0;
    lexical.update(() => $setNodeId(textOf(2), 'a-t'), { discrete: true });
    expect(passes.count).toBeGreaterThan(0);
    const after = ids(lexical);
    expect(after[1]).toBe('a-t');
    expect(after[5]).not.toBe('a-t');
    expect(new Set(after).size).toBe(after.length);
  });

  it('gives a new block an id', () => {
    const lexical = load();
    lexical.update(
      () => {
        const block = $createParagraphNode().append($createTextNode('New'));
        $getRoot().getChildAtIndex(1)!.insertAfter(block);
      },
      { discrete: true },
    );
    const after = ids(lexical);
    expect(after).toHaveLength(8);
    expect(after.every(Boolean)).toBe(true);
    expect(new Set(after).size).toBe(8);
  });

  it('runs the whole pass after an update the transform did not see', () => {
    const lexical = load();
    // A collaboration pull writes without transforms: the duplicate stays for now.
    lexical.update(() => $setNodeId(textOf(2), 'a-t'), { discrete: true, skipTransforms: true });
    expect(ids(lexical)[5]).toBe('a-t');
    passes.count = 0;
    // Typing elsewhere afterwards cannot trust the state it starts from.
    lexical.update(() => textOf(1).setTextContent('Beta!'), { discrete: true });
    expect(passes.count).toBeGreaterThan(0);
    const after = ids(lexical);
    expect(new Set(after).size).toBe(after.length);
  });

  it('runs the whole pass when a node moves to another parent', () => {
    const lexical = load();
    passes.count = 0;
    lexical.update(() => ($getRoot().getFirstChild() as ElementNode).append(textOf(2)), {
      discrete: true,
    });
    expect(passes.count).toBeGreaterThan(0);
    expect(ids(lexical)).toEqual(['a', 'a-t', 'c-t', 'b', 'b-t', 'c']);
  });
});
