import Editor from '@/editor-kernel';
import { CommonPlugin } from '@/plugins/common/plugin';
import { MarkdownPlugin } from '@/plugins/markdown/plugin';
import type { IEditor } from '@/types';

export type Run = string | { format: number; text: string };

export const textJson = (run: Run, id?: string) => ({
  ...(id ? { $: { properties: { nodeId: id } } } : {}),
  detail: 0,
  format: typeof run === 'string' ? 0 : run.format,
  mode: 'normal',
  style: '',
  text: typeof run === 'string' ? run : run.text,
  type: 'text',
  version: 1,
});

export const paragraphJson = (id: string, runs: Run[] | string) => ({
  $: { properties: { nodeId: id } },
  children: (typeof runs === 'string' ? [runs] : runs).map((run, i) =>
    textJson(run, `${id}-t${i}`),
  ),
  direction: null,
  format: '',
  indent: 0,
  textFormat: 0,
  textStyle: '',
  type: 'paragraph',
  version: 1,
});

/** `count` paragraphs `Text i` with node ids `b{i}`; `blocks` replaces some by index. */
export const documentJson = (count: number, blocks: Record<number, Run[]> = {}) => ({
  root: {
    children: Array.from({ length: count }, (_, i) =>
      paragraphJson(`b${i}`, blocks[i] ?? [`Text ${i}`]),
    ),
    direction: null,
    format: '',
    indent: 0,
    type: 'root',
    version: 1,
  },
});

/** A document kernel without DOM, loaded with its stored node ids. */
export function createMasterKernel(
  document: ReturnType<typeof documentJson> | Record<string, unknown> = documentJson(20),
): IEditor {
  const kernel = Editor.createEditor().registerPlugins([MarkdownPlugin, CommonPlugin]);
  kernel.initNodeEditor();
  kernel.setDocument('json', document, { keepId: true });
  return kernel;
}
