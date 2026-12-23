import {
  $getRoot,
  $getSlot,
  $getSlotNames,
  $isElementNode,
  type LexicalNode,
  type SerializedLexicalNode,
} from 'lexical';

export interface SerializedBlock extends SerializedLexicalNode {
  $?: Record<string, any>;
  [key: string]: any;
  children?: SerializedBlock[];
}

/**
 * A node and its subtree as JSON, the way `editorState.toJSON()` writes it (NodeState in `$`,
 * named slots in `$slots`). Lexical 0.46 does not export `$exportNodeJSON`, so this walks
 * `exportJSON()` itself.
 */
export function $serializeBlock(node: LexicalNode): SerializedBlock {
  const data = node.exportJSON() as SerializedBlock;
  if ($isElementNode(node)) data.children = node.getChildren().map($serializeBlock);
  const slots = $getSlotNames(node);
  if (slots.length > 0) {
    const serialized: Record<string, SerializedBlock> = {};
    for (const name of slots) {
      const slot = $getSlot(node, name as never);
      if (slot) serialized[name] = $serializeBlock(slot);
    }
    data.$slots = serialized;
  }
  return data;
}

/** Every top-level block of the active editor state, serialized. */
export function $serializeBlocks(): SerializedBlock[] {
  return $getRoot().getChildren().map($serializeBlock);
}
