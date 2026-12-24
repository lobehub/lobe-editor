import { readFileSync, writeFileSync } from 'node:fs';
import { Session } from 'node:inspector/promises';

import {
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $createRangeSelection,
  $setSelection,
} from 'lexical';
import { act, type FC } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import Editor from '@/editor-kernel';
import { ReactEditor } from '@/editor-kernel/react/react-editor';
import {
  ReactAlertPlugin,
  ReactChartPlugin,
  ReactCodemirrorPlugin,
  ReactCodePlugin,
  ReactCollapsiblePlugin,
  ReactFilePlugin,
  ReactFootnotePlugin,
  ReactHRPlugin,
  ReactImagePlugin,
  ReactLinkPlugin,
  ReactListPlugin,
  ReactLiteXmlPlugin,
  ReactMathPlugin,
  ReactMentionPlugin,
  ReactTablePlugin,
  ReactVideoPlugin,
} from '@/index';
import type { IEditor } from '@/types';

import type { EditorRecycler } from '../core/recycler';
import { getBlockLocator } from '../locator/registry';
import { ReactVirtualizedPlainText } from '../react';
import { installLayout, installResizeObservers } from './dom-harness';

/**
 * Opt-in benchmark: VIRT_BENCH_DOC=<document json> types into a paragraph of that document at
 * 30% of its length and prints the per-keystroke time; VIRT_BENCH_PROFILE=<file> writes a CPU
 * profile of the typing; VIRT_BENCH_TEXTCONTENT=1 adds a textcontent listener on the document
 * editor (a page that shows a placeholder registers one).
 */
const DOC = process.env.VIRT_BENCH_DOC;
// Typed FC<void>, which JSX cannot render without a cast.
const LiteXmlPlugin = ReactLiteXmlPlugin as unknown as FC;
const KEYS = Number(process.env.VIRT_BENCH_KEYS || 40);

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let layout: ReturnType<typeof installLayout>;
let roots: Root[] = [];
const settle = (ms = 20) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

beforeEach(() => {
  installResizeObservers();
  layout = installLayout({ blockHeight: 100, viewportHeight: 800 });
  if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {};
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
});
afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()));
  roots = [];
  document.body.innerHTML = '';
});

const quantile = (values: number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
};

describe.runIf(DOC)('typing benchmark on a long virtualized page', () => {
  it('types into a paragraph at 30%', { timeout: 600_000 }, async () => {
    const content = JSON.parse(readFileSync(DOC!, 'utf8'));
    const kernel: IEditor = Editor.createEditor();
    const root = createRoot(layout.viewport.appendChild(document.createElement('div')));
    roots.push(root);
    const t0 = performance.now();
    await act(async () =>
      root.render(
        <ReactEditor editor={kernel}>
          <ReactListPlugin />
          <ReactHRPlugin />
          <ReactTablePlugin />
          <ReactCodemirrorPlugin />
          <ReactCodePlugin />
          <ReactChartPlugin />
          <ReactMathPlugin />
          <ReactImagePlugin />
          <ReactVideoPlugin />
          <ReactFilePlugin handleUpload={async () => ({ url: '' })} />
          <ReactLinkPlugin />
          <ReactAlertPlugin />
          <ReactCollapsiblePlugin />
          <ReactFootnotePlugin />
          <LiteXmlPlugin />
          <ReactMentionPlugin />
          <ReactVirtualizedPlainText
            content={content}
            editable
            estimateBlockHeight={() => 100}
            overscan={0}
            preserveCapacity={0}
            scrollContainer={layout.viewport}
          />
        </ReactEditor>,
      ),
    );
    for (let i = 0; i < 500 && !getBlockLocator(kernel.getLexicalEditor()); i++) await settle(10);
    await settle();
    const master = kernel.getLexicalEditor()!;
    const canvas = document.querySelector('[data-virtual-editor]') as HTMLElement & {
      virtualEditor: EditorRecycler;
    };
    const controller = canvas.virtualEditor;
    const open = performance.now() - t0;
    if (process.env.VIRT_BENCH_TEXTCONTENT) master.registerTextContentListener(() => {});

    // Scroll to 30% of the rows.
    const target = Math.floor(controller.rows.length * 0.3);
    const paragraphAt = controller.rows.findIndex(
      (row, i) =>
        i >= target &&
        row.data.type === 'paragraph' &&
        (row.data.children as any[])?.length === 1 &&
        (row.data.children as any[])[0].type === 'text',
    );
    await act(async () => controller.scrollTo(paragraphAt));
    for (
      let i = 0;
      i < 20 && !getBlockLocator(master)!.editorOf(controller.rows[paragraphAt].id);
      i++
    )
      await settle(20);
    console.log(
      'VIRT_BENCH_DEBUG',
      controller.rows.length,
      paragraphAt,
      controller.scrollTop,
      controller.pool.slots
        .filter((s) => s.active)
        .map((s) => s.index)
        .join(','),
    );
    const mountedParagraph = controller.pool.slots
      .filter((slot) => slot.active)
      .map((slot) => slot.index)
      .sort((a, b) => a - b)
      .find((index) => {
        const data = controller.rows[index].data;
        return data.type === 'paragraph' && (data.children as any[])?.at(-1)?.type === 'text';
      });
    expect(mountedParagraph).toBeDefined();
    const id = controller.rows[mountedParagraph!].id;
    const island = getBlockLocator(master)!.editorOf(id)!;
    expect(island).toBeTruthy();
    island.getRootElement()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const position = controller.islands
      .get(
        controller.pool.slots.find((slot) => controller.islands.get(slot.id)?.ids.includes(id))!.id,
      )!
      .ids.indexOf(id);
    await act(() => {
      island.update(
        () => {
          const block = $getRoot().getChildAtIndex(position);
          const text = $isElementNode(block) ? block.getLastDescendant() : null;
          if (!$isTextNode(text)) return;
          const selection = $createRangeSelection();
          const end = text.getTextContentSize();
          selection.anchor.set(text.getKey(), end, 'text');
          selection.focus.set(text.getKey(), end, 'text');
          $setSelection(selection);
        },
        { discrete: true },
      );
    });
    await settle();

    const typeKey = (char: string) => {
      const start = performance.now();
      act(() => {
        island.update(
          () => {
            const selection = $getSelection();
            if ($isRangeSelection(selection)) selection.insertText(char);
          },
          { discrete: true },
        );
      });
      return performance.now() - start;
    };
    for (let i = 0; i < 5; i++) {
      typeKey('w');
      await settle(5);
    }
    const profileFile = process.env.VIRT_BENCH_PROFILE;
    const session = profileFile ? new Session() : null;
    if (session) {
      session.connect();
      await session.post('Profiler.enable');
      await session.post('Profiler.setSamplingInterval', { interval: 100 });
      await session.post('Profiler.start');
    }
    const times: number[] = [];
    for (let i = 0; i < KEYS; i++) {
      times.push(typeKey(String.fromCharCode(97 + (i % 26))));
      await settle(5);
    }
    if (session) {
      const { profile } = await session.post('Profiler.stop');
      writeFileSync(profileFile!, JSON.stringify(profile));
      session.disconnect();
    }
    const text = master.getEditorState().read(() => {
      const index = controller.indexOf(id)!;
      return $getRoot().getChildAtIndex(index)!.getTextContent();
    });
    expect(
      text.endsWith(
        'wwwww' +
          Array.from({ length: KEYS }, (_, i) => String.fromCharCode(97 + (i % 26))).join(''),
      ),
    ).toBe(true);
    const result = {
      blocks: controller.rows.length,
      keys: KEYS,
      max: +Math.max(...times).toFixed(2),
      open: +open.toFixed(0),
      p50: +quantile(times, 0.5).toFixed(2),
      p95: +quantile(times, 0.95).toFixed(2),
      textcontent: !!process.env.VIRT_BENCH_TEXTCONTENT,
    };
    console.log('VIRT_BENCH ' + JSON.stringify(result));
    if (process.env.VIRT_BENCH_OUT)
      writeFileSync(process.env.VIRT_BENCH_OUT, JSON.stringify({ ...result, times }, null, 2));
  });
});
