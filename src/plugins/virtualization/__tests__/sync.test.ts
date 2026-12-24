import fs from 'node:fs';
import path from 'node:path';

import {
  $createRangeSelection,
  $getRoot,
  $isElementNode,
  $parseSerializedNode,
  $setSelection,
  type LexicalNode,
} from 'lexical';
import { describe, expect, it } from 'vitest';

import Editor, { moment } from '@/editor-kernel';
import { pluginsForProfile } from '@/__tests__/stored-document-corpus/harness';
import type { IEditor } from '@/types';

import { $syncNode } from '../core/sync';
import type { SerializedBlock } from '../utils/serialize';

const FIXTURES = path.resolve(__dirname, '../../../__tests__/stored-document-corpus/fixtures');

const rootOf = (children: unknown[]) => ({
  root: { children, direction: null, format: '', indent: 0, type: 'root', version: 1 },
});

function kernelWith(children: unknown[]): IEditor {
  const kernel = Editor.createEditor();
  kernel.registerPlugins(pluginsForProfile('codemirror'));
  kernel.initHeadlessEditor();
  kernel.setDocument('json', rootOf(children), { keepId: true });
  return kernel;
}

const exported = (kernel: IEditor) =>
  JSON.parse(JSON.stringify(kernel.getDocument('json'))).root.children as SerializedBlock[];

/** Every node key in the tree under `node`, with its type. */
function $keys(node: LexicalNode, into = new Map<string, string>()) {
  into.set(node.getKey(), node.getType());
  if ($isElementNode(node)) node.getChildren().forEach((child) => $keys(child, into));
  return into;
}

/** Top-level blocks of the stored-document corpus, as the codemirror profile exports them. */
async function corpusBlocks() {
  const blocks: SerializedBlock[] = [];
  for (const name of fs.readdirSync(FIXTURES).sort()) {
    const fixture = JSON.parse(fs.readFileSync(path.join(FIXTURES, name), 'utf8'));
    if (!fixture.profiles?.includes('codemirror')) continue;
    const kernel = kernelWith(fixture.input.root.children);
    await moment();
    blocks.push(...exported(kernel));
    kernel.destroy();
  }
  return blocks;
}

function firstDifference(a: unknown, b: unknown, at = ''): string {
  if (JSON.stringify(a) === JSON.stringify(b)) return '';
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const found = firstDifference((a as any)[key], (b as any)[key], `${at}.${key}`);
      if (found) return found;
    }
  }
  return `${at}: ${JSON.stringify(a)?.slice(0, 80)} vs ${JSON.stringify(b)?.slice(0, 80)}`;
}

/** What replacing the block with a node parsed from `to` exports: the oracle for an in-place sync. */
async function replaced(from: SerializedBlock, to: SerializedBlock) {
  const kernel = kernelWith([from]);
  await moment();
  kernel
    .getLexicalEditor()!
    .update(() => void $getRoot().getFirstChild()!.replace($parseSerializedNode(to)), {
      discrete: true,
    });
  await moment();
  const result = exported(kernel)[0];
  kernel.destroy();
  return result;
}

function idsOf(block: SerializedBlock, into = new Set<string>()) {
  if (block.$?.properties?.nodeId) into.add(block.$.properties.nodeId);
  block.children?.forEach((child) => idsOf(child, into));
  return into;
}

/** Without node ids and without the zero-width cursor padding a transform adds beside inline code. */
function withoutIds(block: SerializedBlock): SerializedBlock {
  return JSON.parse(
    JSON.stringify(block, (key, value) => {
      if (key === 'nodeId' || key === 'id') return undefined;
      if (key === 'children' && Array.isArray(value))
        return value.filter((child) => child?.type !== 'cursor');
      return value;
    }),
  );
}

/** `block` with every node id prefixed, so none matches a node of another block by id. */
function foreignIds(block: SerializedBlock): SerializedBlock {
  const copy = structuredClone(block);
  const visit = (node: SerializedBlock) => {
    if (node.$?.properties?.nodeId) node.$.properties.nodeId = `t-${node.$.properties.nodeId}`;
    if ('id' in node) delete node.id;
    node.children?.forEach(visit);
  };
  visit(copy);
  return copy;
}

async function sync(from: SerializedBlock, to: SerializedBlock) {
  const kernel = kernelWith([from]);
  await moment();
  const editor = kernel.getLexicalEditor()!;
  const start = exported(kernel)[0];
  let before = new Map<string, string>();
  let after = new Map<string, string>();
  let topKept = false;
  editor.update(
    () => {
      const node = $getRoot().getFirstChild()!;
      before = $keys(node);
      const synced = $syncNode(node, to);
      topKept = synced.getKey() === node.getKey();
    },
    { discrete: true },
  );
  await moment();
  editor.getEditorState().read(() => {
    after = $keys($getRoot().getFirstChild()!);
  });
  const result = exported(kernel)[0];
  kernel.destroy();
  const kept = [...after].filter(([key, type]) => before.get(key) === type).map(([, type]) => type);
  return { kept, result, start, topKept };
}

describe('$syncNode', () => {
  it('brings every corpus block to another block of its type in place', async () => {
    const blocks = await corpusBlocks();
    const byType = new Map<string, SerializedBlock[]>();
    for (const block of blocks) {
      const list = byType.get(block.type) ?? [];
      if (!list.some((other) => JSON.stringify(other) === JSON.stringify(block))) list.push(block);
      byType.set(block.type, list);
    }
    const keptTypes = new Set<string>();
    const failures: string[] = [];
    for (const [type, list] of byType) {
      // Up to six pairs per type, both directions.
      for (let i = 0; i + 1 < list.length && i < 6; i++) {
        for (const [from, to] of [
          [list[i], list[i + 1]],
          [list[i + 1], list[i]],
        ]) {
          // Disjoint ids: children can only be matched by position, the harder case.
          const target = foreignIds(to);
          const { kept: keptNodes, result, topKept } = await sync(from, target);
          const expected = await replaced(from, target);
          if (!topKept) failures.push(`${type}: replaced`);
          // Ids the load mints for id-less nodes are random on both sides; stored ids must survive.
          // A fresh parse can normalize what the stored target kept: either is a correct result.
          const same = (other: SerializedBlock) =>
            JSON.stringify(withoutIds(result)) === JSON.stringify(withoutIds(other));
          if (!same(expected) && !same(target))
            failures.push(`${type}: ${firstDifference(withoutIds(result), withoutIds(expected))}`);
          const kept = idsOf(result);
          const lost = [...idsOf(expected)].filter((id) => idsOf(target).has(id) && !kept.has(id));
          if (lost.length) failures.push(`${type}: lost ids ${lost.join(',')}`);
          keptNodes.forEach((name) => keptTypes.add(name));
        }
      }
    }
    expect(failures).toEqual([]);
    // The node types the design lists for adapters, wherever the corpus holds two of them.
    expect([...keptTypes].sort()).toEqual(
      expect.arrayContaining([
        'code',
        'heading',
        'link',
        'list',
        'listitem',
        'paragraph',
        'quote',
        'table',
        'tablecell',
        'tablerow',
        'text',
      ]),
    );
  }, 120_000);

  it('keeps the CodeMirror node when its code and language change', async () => {
    const code = (text: string, lang: string) => ({
      $: { properties: { nodeId: 'c1' } },
      code: text,
      codeTheme: 'default',
      language: lang,
      type: 'code',
      version: 1,
    });
    const from = (await sync(code('a', 'js'), code('a', 'js'))).result;
    const to = { ...from, code: 'const b = 1;', language: 'ts' };
    const { result, topKept } = await sync(from, to);
    expect(topKept).toBe(true);
    expect(result).toEqual(to);
  });

  it('keeps a collapsible and its children when it is collapsed', async () => {
    const collapsible = (collapsed: boolean) => ({
      $: { properties: { nodeId: 'k1' } },
      children: [
        {
          $: { properties: { nodeId: 'k1p' } },
          children: [
            {
              $: { properties: { nodeId: 'k1t' } },
              detail: 0,
              format: 0,
              mode: 'normal',
              style: '',
              text: 'Inside',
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
        },
      ],
      collapsed,
      direction: null,
      format: '',
      indent: 0,
      title: 'Details',
      type: 'collapsible',
      version: 1,
    });
    const from = (await sync(collapsible(false), collapsible(false))).result;
    const to = (await sync(collapsible(true), collapsible(true))).result;
    const { kept, result, topKept } = await sync(from, to);
    expect(topKept).toBe(true);
    expect(kept).toEqual(expect.arrayContaining(['collapsible', 'paragraph', 'text']));
    expect(result).toEqual(to);
  });

  it('keeps the siblings after an inserted list item, matched by node id', async () => {
    const item = (id: string, text: string) => ({
      $: { properties: { nodeId: id } },
      checked: undefined,
      children: [
        {
          $: { properties: { nodeId: `${id}t` } },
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
      type: 'listitem',
      value: 1,
      version: 1,
    });
    const list = (items: any[]): SerializedBlock => ({
      $: { properties: { nodeId: 'l1' } },
      children: items,
      direction: null,
      format: '',
      indent: 0,
      listType: 'bullet',
      start: 1,
      tag: 'ul',
      textFormat: 0,
      textStyle: '',
      type: 'list',
      version: 1,
    });
    const from = (
      await sync(
        list([item('i1', 'One'), item('i3', 'Three')]),
        list([item('i1', 'One'), item('i3', 'Three')]),
      )
    ).result;
    const kernel = kernelWith([from]);
    await moment();
    const editor = kernel.getLexicalEditor()!;
    const keyOf = (index: number) =>
      editor.getEditorState().read(() => {
        const node = $getRoot().getFirstChild();
        return $isElementNode(node) ? node.getChildAtIndex(index)?.getKey() : undefined;
      });
    const third = keyOf(1);
    const target = JSON.parse(JSON.stringify(from));
    target.children.splice(1, 0, { ...item('i2', 'Two'), value: 2 });
    target.children[2].value = 3;
    editor.update(() => void $syncNode($getRoot().getFirstChild()!, target), { discrete: true });
    await moment();
    expect(keyOf(2)).toBe(third);
    expect(exported(kernel)[0].children!.map((child) => child.children![0].text)).toEqual([
      'One',
      'Two',
      'Three',
    ]);
    kernel.destroy();
  });

  it('replaces a node whose type changed', async () => {
    const paragraph = (
      await sync(
        {
          children: [],
          direction: null,
          format: '',
          indent: 0,
          textFormat: 0,
          textStyle: '',
          type: 'paragraph',
          version: 1,
        },
        {
          children: [],
          direction: null,
          format: '',
          indent: 0,
          textFormat: 0,
          textStyle: '',
          type: 'paragraph',
          version: 1,
        },
      )
    ).result;
    const heading = { ...paragraph, tag: 'h2', type: 'heading' };
    const { result, topKept } = await sync(paragraph, heading as SerializedBlock);
    expect(topKept).toBe(false);
    expect(result.type).toBe('heading');
  });

  it('keeps a caret after a remote change before it beside the same characters', async () => {
    const paragraph = (text: string) => ({
      $: { properties: { nodeId: 'p1' } },
      children: [
        {
          $: { properties: { nodeId: 'p1t' } },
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
    const from = (await sync(paragraph('Hello world'), paragraph('Hello world'))).result;
    const kernel = kernelWith([from]);
    await moment();
    const editor = kernel.getLexicalEditor()!;
    let offset = -1;
    editor.update(
      () => {
        const text = $getRoot().getFirstDescendant()!;
        const selection = $createRangeSelection();
        selection.anchor.set(text.getKey(), 6, 'text');
        selection.focus.set(text.getKey(), 6, 'text');
        $setSelection(selection);
      },
      { discrete: true },
    );
    editor.update(
      () => {
        $syncNode($getRoot().getFirstChild()!, paragraph('Hey, hello world') as SerializedBlock);
      },
      { discrete: true },
    );
    editor.getEditorState().read(() => {
      offset =
        $getRoot().getFirstDescendant() && editor.getEditorState()._selection
          ? (editor.getEditorState()._selection as any).anchor.offset
          : -1;
    });
    // "world" moved from 6 to 11.
    expect(offset).toBe(11);
    kernel.destroy();
  });
});
