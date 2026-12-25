import type { SerializedEditorState, SerializedLexicalNode } from 'lexical';

/** Top-level blocks from which a document only mounts the blocks near the viewport. */
export const VIRTUAL_MIN_BLOCKS = 150;
/** Lexical nodes from which a document of few, large blocks is virtualized too. */
export const VIRTUAL_MIN_NODES = 5000;

type SerializedNode = SerializedLexicalNode & { children?: SerializedNode[] };

const countNodes = (nodes: SerializedNode[] = [], limit: number): number => {
  let count = 0;
  const stack = [...nodes];
  while (stack.length > 0 && count < limit) {
    const node = stack.pop()!;
    count += 1;
    if (Array.isArray(node.children)) stack.push(...node.children);
  }
  return count;
};

/**
 * Whether a stored document is long enough to render virtualized: at least
 * {@link VIRTUAL_MIN_BLOCKS} top-level blocks or {@link VIRTUAL_MIN_NODES} nodes.
 *
 * Decide it once, from the document as loaded, before the editor first renders: switching the
 * surface later remounts every block under the reader.
 */
export function shouldVirtualize(
  state: SerializedEditorState | string | null | undefined,
  thresholds: { minBlocks?: number; minNodes?: number } = {},
): boolean {
  if (!state) return false;
  let parsed: SerializedEditorState;
  try {
    parsed = typeof state === 'string' ? (JSON.parse(state) as SerializedEditorState) : state;
  } catch {
    return false;
  }
  const blocks = (parsed?.root as SerializedNode | undefined)?.children;
  if (!Array.isArray(blocks) || blocks.length === 0) return false;
  const minBlocks = thresholds.minBlocks ?? VIRTUAL_MIN_BLOCKS;
  const minNodes = thresholds.minNodes ?? VIRTUAL_MIN_NODES;
  if (blocks.length >= minBlocks) return true;
  return countNodes(blocks, minNodes) >= minNodes;
}
