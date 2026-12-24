import type { SerializedEditorState } from 'lexical';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import Editor, { moment } from '@/editor-kernel';
import { DEFAULT_HEADLESS_EDITOR_PLUGINS } from '@/headless';

import stored from './fixtures/stored-inline-code.json';

/**
 * A page is loaded with `setDocument('json', body, { keepId: true })` and saved with
 * `getDocument('json')`, so a body goes through this round trip once per visit. Inline code used
 * to gain a cursor node on every load (3,856 inline codes: +590 KB per visit).
 */

type Json = { children?: Json[]; id?: string; text?: string; type: string; [key: string]: unknown };
type Mode = 'dom' | 'headless';

// jsdom has no ResizeObserver; the table plugin observes its scroll container.
let restoreResizeObserver: (() => void) | undefined;
beforeAll(() => {
  if (typeof globalThis.ResizeObserver !== 'undefined') return;
  globalThis.ResizeObserver = class {
    disconnect() {}
    observe() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver;
  restoreResizeObserver = () => {
    delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
  };
});
afterAll(() => restoreResizeObserver?.());

async function load(data: unknown, mode: Mode): Promise<{ root: Json }> {
  const kernel = Editor.createEditor();
  kernel.registerPlugins([...DEFAULT_HEADLESS_EDITOR_PLUGINS]);
  let root: HTMLElement | undefined;
  if (mode === 'dom') {
    root = document.createElement('div');
    document.body.append(root);
    kernel.setRootElement(root);
  } else {
    kernel.initHeadlessEditor();
  }
  try {
    kernel.setDocument('json', structuredClone(data), { keepId: true });
    await moment();
    await moment();
    const output = kernel.getDocument('json') as unknown as SerializedEditorState;
    return JSON.parse(JSON.stringify(output));
  } finally {
    kernel.destroy();
    root?.remove();
  }
}

const walk = (node: Json, visit: (node: Json) => void) => {
  visit(node);
  node.children?.forEach((child) => walk(child, visit));
};

const nodeCount = (doc: { root: Json }) => {
  let count = 0;
  walk(doc.root, () => (count += 1));
  return count;
};

const inlineCodes = (doc: { root: Json }) => {
  const codes: Json[] = [];
  walk(doc.root, (node) => {
    if (node.type === 'codeInline') codes.push(node);
  });
  return codes;
};

const childTypes = (node: Json) => (node.children ?? []).map((child) => child.type);

/** The fixture with every run of leading cursors inside inline code cut to one. */
const withOneCursor = (doc: { root: unknown }): { root: Json } => {
  const copy = structuredClone(doc) as { root: Json };
  walk(copy.root, (node) => {
    if (node.type !== 'codeInline' || !node.children) return;
    node.children = node.children.filter(
      (child, index, all) => !(child.type === 'cursor' && all[index - 1]?.type === 'cursor'),
    );
  });
  return copy;
};

const STORED_INLINE_CODES = 9;

describe.each<Mode>(['headless', 'dom'])('inline code cursor on load (%s)', (mode) => {
  it('keeps a stored body unchanged across load and save cycles', async () => {
    const input = withOneCursor(stored);
    let doc: { root: Json } = input;
    const outputs: { root: Json }[] = [];
    for (let cycle = 0; cycle < 5; cycle++) {
      doc = await load(doc, mode);
      outputs.push(doc);
    }

    for (const output of outputs) {
      const codes = inlineCodes(output);
      expect(codes).toHaveLength(STORED_INLINE_CODES);
      for (const code of codes) expect(childTypes(code)).toEqual(['cursor', 'text']);
      expect(nodeCount(output)).toBe(nodeCount(input));
    }
    for (const output of outputs.slice(1)) expect(output).toEqual(outputs[0]);
  });

  it('collapses the cursors earlier loads added to a stored inline code', async () => {
    const storedCodes = inlineCodes(stored as unknown as { root: Json });
    for (const code of storedCodes) {
      expect(childTypes(code)).toEqual(['cursor', 'cursor', 'cursor', 'text']);
    }

    const output = await load(stored, mode);
    const codes = inlineCodes(output);
    expect(codes).toHaveLength(STORED_INLINE_CODES);
    codes.forEach((code, index) => {
      const [firstCursor, , , text] = storedCodes[index].children!;
      expect(childTypes(code)).toEqual(['cursor', 'text']);
      // The first stored cursor and the text keep their node ids.
      expect(code.children!.map((child) => child.id)).toEqual([firstCursor.id, text.id]);
      expect(code.children![1].text).toBe(text.text);
    });
    expect(nodeCount(output)).toBe(nodeCount(withOneCursor(stored)));
    expect(await load(output, mode)).toEqual(output);
  });

  it('still adds the leading cursor to an inline code stored without one', async () => {
    const doc = {
      root: {
        children: [
          {
            children: [
              {
                detail: 0,
                format: 0,
                mode: 'normal',
                style: '',
                text: 'a ',
                type: 'text',
                version: 1,
              },
              {
                children: [
                  {
                    detail: 0,
                    format: 0,
                    mode: 'normal',
                    style: '',
                    text: 'code',
                    type: 'text',
                    version: 1,
                  },
                ],
                direction: 'ltr',
                format: '',
                indent: 0,
                type: 'codeInline',
                version: 1,
              },
              {
                detail: 0,
                format: 0,
                mode: 'normal',
                style: '',
                text: ' b',
                type: 'text',
                version: 1,
              },
            ],
            direction: 'ltr',
            format: '',
            indent: 0,
            type: 'paragraph',
            version: 1,
          },
        ],
        direction: 'ltr',
        format: '',
        indent: 0,
        type: 'root',
        version: 1,
      },
    };

    const first = await load(doc, mode);
    expect(inlineCodes(first).map(childTypes)).toEqual([['cursor', 'text']]);
    const second = await load(first, mode);
    expect(inlineCodes(second).map(childTypes)).toEqual([['cursor', 'text']]);
    expect(nodeCount(second)).toBe(nodeCount(first));
  });

  it('keeps inline code imported from Markdown at one cursor after saving and reopening', async () => {
    const kernel = Editor.createEditor();
    kernel.registerPlugins([...DEFAULT_HEADLESS_EDITOR_PLUGINS]);
    kernel.initHeadlessEditor();
    kernel.setDocument('markdown', 'Run `pnpm install` then `pnpm test`.\n\n- item with `code`\n');
    const imported = JSON.parse(JSON.stringify(kernel.getDocument('json'))) as { root: Json };
    kernel.destroy();

    expect(inlineCodes(imported).map(childTypes)).toEqual([
      ['cursor', 'text'],
      ['cursor', 'text'],
      ['cursor', 'text'],
    ]);
    const reopened = await load(await load(imported, mode), mode);
    expect(inlineCodes(reopened).map(childTypes)).toEqual(inlineCodes(imported).map(childTypes));
    expect(nodeCount(reopened)).toBe(nodeCount(imported));
  });
});
