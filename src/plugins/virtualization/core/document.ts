import { $getRoot, type LexicalEditor, type LexicalNode } from 'lexical';

import { $getNodeId } from '@/plugins/common/node/node-id';

import { $serializeBlock, type SerializedBlock } from '../utils/serialize';

export interface DocumentRow {
  data: SerializedBlock;
  /** The block's `$.properties.nodeId`, else its node key. */
  id: string;
  key: string;
  node: LexicalNode;
  /** Islands are reused between rows of the same pool. */
  pool: string;
}

/** The block id a locator addresses a top-level node by: its nodeId, else its key. */
export const $blockIdOf = (node: LexicalNode) => $getNodeId(node) ?? node.getKey();

const poolOf = (data: SerializedBlock) =>
  `${data.type}:${data.tag ?? data.listType ?? data.language ?? ''}`;

/**
 * The document editor's top-level blocks as rows, kept current from update payloads: only the
 * blocks an update dirtied are serialized again. Read-only: the rows are never written back.
 */
export class VirtualDocument {
  rows: DocumentRow[] = [];
  onChange?: () => void;
  private unsubscribe: () => void;

  constructor(readonly editor: LexicalEditor) {
    this.read();
    this.unsubscribe = editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
      if (!dirtyElements.size && !dirtyLeaves.size) return;
      this.read(new Set([...dirtyElements.keys(), ...dirtyLeaves]));
      this.onChange?.();
    });
  }

  private read(dirty?: Set<string>) {
    const previous = new Map(this.rows.map((row) => [row.key, row]));
    this.rows = this.editor.getEditorState().read(() =>
      $getRoot()
        .getChildren()
        .map((node) => {
          const key = node.getKey();
          const old = previous.get(key);
          if (old?.node === node && !dirty?.has(key)) return old;
          const data = $serializeBlock(node);
          return { data, id: $blockIdOf(node), key, node, pool: poolOf(data) };
        }),
    );
  }

  dispose() {
    this.unsubscribe();
  }
}
