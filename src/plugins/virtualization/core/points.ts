import {
  $getRoot,
  $isElementNode,
  $isTextNode,
  type ElementNode,
  type LexicalNode,
  type PointType,
} from 'lexical';

/**
 * A selection point addressed by its top-level block, not by node key: island editors and the
 * document editor hold the same block under different keys, but under the same child path.
 */
export interface BlockPoint {
  /** Index of the top-level block among the blocks of the editor that read the point. */
  block: number;
  offset: number;
  /** Child indices from the top-level block down to the point's node. */
  path: number[];
  type: 'element' | 'text';
}

/** The point's node path from its top-level block, or null for a point on the root. */
export function $toBlockPoint(
  point: Pick<PointType, 'getNode' | 'offset' | 'type'>,
): BlockPoint | null {
  const path: number[] = [];
  let node: LexicalNode | null = point.getNode();
  while (node && node.getParent() && node.getParent()!.getType() !== 'root') {
    path.unshift(node.getIndexWithinParent());
    node = node.getParent();
  }
  if (!node?.getParent()) return null;
  return { block: node.getIndexWithinParent(), offset: point.offset, path, type: point.type };
}

/** The node at `path` under `top`, when the structure still matches. */
export function $nodeAtPath(top: LexicalNode | null, path: number[]): LexicalNode | null {
  let node: LexicalNode | null = top;
  for (const index of path) {
    if (!node || !$isElementNode(node)) return null;
    node = node.getChildAtIndex(index);
  }
  return node;
}

/** The key, offset and type a `BlockPoint` resolves to under `top`, or null if it does not fit. */
export function $fromBlockPoint(top: LexicalNode | null, point: BlockPoint) {
  const node = $nodeAtPath(top, point.path);
  if (!node) return null;
  if (point.type === 'text') {
    if (!$isTextNode(node) || point.offset > node.getTextContentSize()) return null;
  } else if (!$isElementNode(node) || point.offset > node.getChildrenSize()) return null;
  return { key: node.getKey(), offset: point.offset, type: point.type };
}

/** The top-level block at `index` of the active editor state. */
export const $topLevelAt = (index: number) => $getRoot().getChildAtIndex(index);

/**
 * The character offset of a point within the text of the top-level block `top` (its
 * `getTextContent()`), or null when the point is outside it. Element points count the text of
 * the children before them.
 */
export function $textOffsetIn(
  top: LexicalNode,
  key: string,
  offset: number,
  type: 'element' | 'text',
) {
  let total = 0;
  let found: number | null = null;
  const visit = (node: LexicalNode): boolean => {
    if (node.getKey() === key) {
      if (type === 'text') found = total + offset;
      else {
        let inner = total;
        ($isElementNode(node) ? node.getChildren().slice(0, offset) : []).forEach(
          (child) => (inner += child.getTextContentSize()),
        );
        found = inner;
      }
      return true;
    }
    if ($isElementNode(node)) {
      const children = node.getChildren();
      for (let i = 0; i < children.length; i++) {
        if (visit(children[i])) return true;
        // getTextContent joins block children with two newlines.
        if (i < children.length - 1 && $isElementNode(children[i]) && !children[i].isInline())
          total += 2;
      }
      return false;
    }
    total += node.getTextContentSize();
    return false;
  };
  visit(top);
  return found as number | null;
}

/** The text node and offset at a character offset of the top-level block `top`, or null. */
export function $textPointAt(top: LexicalNode, textOffset: number) {
  let remaining = textOffset;
  let result: { key: string; offset: number } | null = null;
  const visit = (node: LexicalNode): boolean => {
    if ($isTextNode(node)) {
      const size = node.getTextContentSize();
      if (remaining <= size) {
        result = { key: node.getKey(), offset: remaining };
        return true;
      }
      remaining -= size;
      return false;
    }
    if ($isElementNode(node)) {
      const children = (node as ElementNode).getChildren();
      for (let i = 0; i < children.length; i++) {
        if (visit(children[i])) return true;
        if (i < children.length - 1 && $isElementNode(children[i]) && !children[i].isInline())
          remaining -= 2;
        if (remaining < 0) return false;
      }
      return false;
    }
    remaining -= node.getTextContentSize();
    return false;
  };
  visit(top);
  return result as { key: string; offset: number } | null;
}
