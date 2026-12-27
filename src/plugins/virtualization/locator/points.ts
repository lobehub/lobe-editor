import { createDOMRange } from '@lexical/selection';
import {
  $getNodeByKey,
  $getRoot,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
} from 'lexical';

import { $blockIdOf } from '../core/document';
import { $nodeAtPath, $textOffsetIn, $textPointAt } from '../core/points';

/** A point in the document editor's state (a selection point, a collaboration cursor). */
export interface DocumentPoint {
  key: NodeKey;
  offset: number;
  type?: 'element' | 'text';
}

/** A DOM range in the editor that renders it (an island under virtualization). */
export interface RenderedRange {
  editor: LexicalEditor;
  range: Range;
}

/** Where a block renders: the editor and the block's index among that editor's root children. */
export interface BlockRenderer {
  editor: LexicalEditor;
  position: number;
}

function $topLevelPath(node: LexicalNode | null) {
  const path: number[] = [];
  while (node && node.getParent() && node.getParent()!.getType() !== 'root') {
    path.unshift(node.getIndexWithinParent());
    node = node.getParent();
  }
  return node?.getParent() ? { path, top: node } : null;
}

/**
 * Text offsets and DOM ranges of document points, for painting comments, highlights and remote
 * carets on whichever surface renders the document. Offsets count the block's `getTextContent()`
 * in the document editor; ranges exist only for mounted blocks.
 */
export function createPointApi(
  master: LexicalEditor,
  keyOf: (blockId: string) => NodeKey | null,
  rendererOf: (blockId: string) => BlockRenderer | null,
) {
  const locate = (point: DocumentPoint) =>
    master.getEditorState().read(() => {
      const found = $topLevelPath($getNodeByKey(point.key));
      return found ? { blockId: $blockIdOf(found.top), path: found.path } : null;
    });
  /** The node of the renderer at the same path under the same block. */
  const renderedNode = (renderer: BlockRenderer, path: number[]) =>
    $nodeAtPath($getRoot().getChildAtIndex(renderer.position), path);

  const domRange = (anchor: DocumentPoint, focus: DocumentPoint = anchor): RenderedRange | null => {
    const from = locate(anchor);
    const to = locate(focus);
    if (!from || !to) return null;
    const renderer = rendererOf(from.blockId);
    const other = from.blockId === to.blockId ? renderer : rendererOf(to.blockId);
    if (!renderer || !other || other.editor !== renderer.editor) return null;
    const { editor } = renderer;
    return editor.getEditorState().read(() => {
      const start = renderedNode(renderer, from.path);
      const end = renderedNode(other, to.path);
      if (!start || !end) return null;
      const range = createDOMRange(editor, start, anchor.offset, end, focus.offset);
      return range ? { editor, range } : null;
    });
  };

  return {
    domRange,
    text(blockId: string) {
      const key = keyOf(blockId);
      return key
        ? master.getEditorState().read(() => $getNodeByKey(key)?.getTextContent() ?? null)
        : null;
    },
    textOffset(point: DocumentPoint) {
      return master.getEditorState().read(() => {
        const found = $topLevelPath($getNodeByKey(point.key));
        if (!found) return null;
        const offset = $textOffsetIn(found.top, point.key, point.offset, point.type ?? 'text');
        return offset === null ? null : { blockId: $blockIdOf(found.top), offset };
      });
    },
    textRange(blockId: string, start: number, end: number): RenderedRange | null {
      const key = keyOf(blockId);
      if (!key) return null;
      const points = master.getEditorState().read(() => {
        const top = $getNodeByKey(key);
        if (!top) return null;
        const from = $textPointAt(top, start);
        const to = $textPointAt(top, end);
        return from && to ? { from, to } : null;
      });
      return points
        ? domRange({ ...points.from, type: 'text' }, { ...points.to, type: 'text' })
        : null;
    },
  };
}
