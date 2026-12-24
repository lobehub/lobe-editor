import {
  $getEditor,
  $getNodeByKey,
  $getRoot,
  $parseSerializedNode,
  type EditorState,
  type ElementNode,
  HISTORY_MERGE_TAG,
  HISTORY_PUSH_TAG,
  type LexicalEditor,
  type LexicalNode,
  RootNode,
} from 'lexical';

import { $getNodeId } from '@/plugins/common/node/node-id';

import { $serializeBlock, type SerializedBlock } from '../utils/serialize';
import { $syncNode } from './sync';
import { registerRootTextCache } from './text-cache';

export interface DocumentRow {
  data: SerializedBlock;
  /** The block's `$.properties.nodeId`, else its node key. */
  id: string;
  key: string;
  node: LexicalNode;
  /** Islands are reused between rows of the same pool. */
  pool: string;
}

/** Tag prefix of the document updates an island wrote back; the suffix is the island's slot id. */
export const VIRTUAL_ISLAND_TAG_PREFIX = 'virtual-island:';
/** Consecutive write-backs of one island within this window are one undo step. */
const MERGE_WINDOW_MS = 600;

/** The block id a locator addresses a top-level node by: its nodeId, else its key. */
export const $blockIdOf = (node: LexicalNode) => $getNodeId(node) ?? node.getKey();

const poolOf = (data: SerializedBlock) =>
  `${data.type}:${data.tag ?? data.listType ?? data.language ?? ''}`;

const nodeIdOf = (data: SerializedBlock): string | undefined => {
  const id = data.$?.properties?.nodeId;
  return typeof id === 'string' && id ? id : undefined;
};

/**
 * The document editor's top-level blocks as rows, kept current from update payloads: only the
 * blocks an update dirtied (or replaced, as an undo does) are serialized again. Islands write
 * their edits back through `replace`, which updates the document's own nodes in place.
 */
export class VirtualDocument {
  rows: DocumentRow[] = [];
  /**
   * Called after the rows changed, with the island tag when an island's write-back changed them.
   * `structural` is false when the same rows (keys and ids, in order) remain and only their content
   * changed.
   */
  onChange?: (source: string | undefined, tags: Set<string>, structural: boolean) => void;
  /** The top-level keys the last `replace` left in place of the island's rows. */
  lastReplace?: { keys: string[]; source: string };
  private unsubscribe: () => void;
  private lastEdit?: { count: number; ids: string; source: string; time: number };
  /** Row index by node key. */
  private positions = new Map<string, number>();
  /** Whether the last `read` changed the row list itself (not only row content). */
  private structural = true;
  /** States reached by an update whose dirty sets list every change (see the root transform). */
  private incremental = new WeakSet<EditorState>();
  private stopTransform: () => void;
  private stopTextCache: () => void;

  constructor(readonly editor: LexicalEditor) {
    this.read();
    this.stopTextCache = registerRootTextCache(editor);
    this.stopTransform = editor.registerNodeTransform(RootNode, () => {
      const active = $getEditor();
      // FULL_RECONCILE (2): a replaced state, whose changes no dirty set lists.
      if (active._pendingEditorState && active._dirtyType !== 2)
        this.incremental.add(active._pendingEditorState);
    });
    this.unsubscribe = editor.registerUpdateListener(
      ({ dirtyElements, dirtyLeaves, editorState, prevEditorState, tags }) => {
        const dirty = new Set([...dirtyElements.keys(), ...dirtyLeaves]);
        // Dirty sets list every changed node (with its ancestors) only for an update whose
        // transforms ran on it; a replaced state (setEditorState) only marks the root.
        const listed = dirty.size === 0 || this.incremental.has(editorState);
        const changed =
          (listed ? this.readChanged(dirty, prevEditorState) : undefined) ?? this.read(dirty);
        if (!changed) return;
        const source = [...tags].find((tag) => tag.startsWith(VIRTUAL_ISLAND_TAG_PREFIX));
        if (!source) this.lastEdit = undefined;
        this.onChange?.(source, tags, this.structural);
      },
    );
  }

  /** The row id of a top-level node key. */
  idOfKey(key: string) {
    const index = this.positions.get(key);
    return index === undefined ? undefined : this.rows[index]?.id;
  }

  /**
   * Re-reads only the dirty rows when the top-level list itself did not change (no block moved,
   * arrived or left): proportional to the update, not to the document. Undefined when it did, and
   * the whole list must be read again.
   */
  private readChanged(dirty: Set<string>, previous: EditorState): boolean | undefined {
    const state = this.editor.getEditorState();
    const nodes = state._nodeMap;
    const before = previous._nodeMap;
    const root = nodes.get('root') as ElementNode | undefined;
    const oldRoot = before.get('root') as ElementNode | undefined;
    if (
      !root ||
      !oldRoot ||
      root.__size !== this.rows.length ||
      root.__size !== oldRoot.__size ||
      root.__first !== oldRoot.__first ||
      root.__last !== oldRoot.__last
    )
      return undefined;
    const touched: number[] = [];
    for (const key of dirty) {
      if (key === 'root') continue;
      const node = nodes.get(key);
      const old = before.get(key);
      const position = this.positions.get(key);
      const topLevel = node?.__parent === 'root' || old?.__parent === 'root';
      if (!topLevel) continue;
      // A top-level block arrived, left or moved: the list changed.
      if (
        position === undefined ||
        !node ||
        !old ||
        node.__parent !== old.__parent ||
        node.__prev !== old.__prev ||
        node.__next !== old.__next
      )
        return undefined;
      touched.push(position);
    }
    if (!touched.length) {
      this.structural = false;
      return false;
    }
    const rows = this.rows.slice();
    let structural = false;
    state.read(() => {
      for (const index of touched) {
        const node = $getNodeByKey(rows[index].key)!;
        const data = $serializeBlock(node);
        const row = { data, id: $blockIdOf(node), key: node.getKey(), node, pool: poolOf(data) };
        if (row.id !== rows[index].id || row.pool !== rows[index].pool) structural = true;
        rows[index] = row;
      }
    });
    this.rows = rows;
    this.structural = structural;
    return true;
  }

  /** Re-reads the rows; true when any row changed. */
  private read(dirty?: Set<string>) {
    const previous = new Map(this.rows.map((row) => [row.key, row]));
    let changed = false;
    const rows = this.editor.getEditorState().read(() =>
      $getRoot()
        .getChildren()
        .map((node, index) => {
          const key = node.getKey();
          const old = previous.get(key);
          if (old?.node === node && !dirty?.has(key)) {
            if (this.rows[index] !== old) changed = true;
            return old;
          }
          changed = true;
          const data = $serializeBlock(node);
          return { data, id: $blockIdOf(node), key, node, pool: poolOf(data) };
        }),
    );
    if (rows.length !== this.rows.length) changed = true;
    this.rows = rows;
    this.positions = new Map(rows.map((row, index) => [row.key, index]));
    this.structural = true;
    return changed;
  }

  /**
   * Writes an island's blocks back over the rows `ids` (contiguous). Blocks are matched to the
   * document's nodes by node id and updated in place (see `$syncNode`), so a collaboration
   * binding sees an edit, not a delete and an insert; unmatched blocks are created, unmatched
   * rows removed. The document editor's transforms mint ids for new nodes and repair duplicates.
   */
  replace(
    ids: string[],
    children: SerializedBlock[],
    source: string,
    mergeHistory = false,
    /** Runs at the end of the same update with the blocks now in place (to set the selection). */
    after?: (placed: LexicalNode[]) => void,
  ) {
    const first = this.rows.findIndex((row) => row.id === ids[0]);
    if (first < 0 || ids.some((id, i) => this.rows[first + i]?.id !== id))
      throw new Error('Virtual editor island is stale or noncontiguous');
    const keys = this.rows.slice(first, first + ids.length).map((row) => row.key);
    const tag = `${VIRTUAL_ISLAND_TAG_PREFIX}${source}`;
    const now = Date.now();
    const merge =
      mergeHistory ||
      (this.lastEdit?.source === source &&
        this.lastEdit.ids === ids.join(',') &&
        this.lastEdit.count === children.length &&
        children.length === ids.length &&
        now - this.lastEdit.time < MERGE_WINDOW_MS);
    this.editor.update(
      () => {
        const original = keys.map((key) => $getNodeByKey(key));
        if (original.some((node) => !node)) throw new Error('Virtual editor block was removed');
        const nodes = original as LexicalNode[];
        const byId = new Map(nodes.map((node, i) => [ids[i], node]));
        const claimed = new Set(children.map(nodeIdOf).filter((id): id is string => !!id));
        const kept = new Set<LexicalNode>();
        let tail: LexicalNode | undefined;
        const placed: LexicalNode[] = [];
        children.forEach((data, index) => {
          const id = nodeIdOf(data);
          let existing = id ? byId.get(id) : undefined;
          // A block the island split or created has no id yet: the row at its position, when
          // no other block claims it and the type matches, is the one it continues.
          if (!existing && !id) {
            const candidate = nodes[index];
            if (
              candidate &&
              !kept.has(candidate) &&
              candidate.getType() === data.type &&
              !claimed.has(ids[index])
            )
              existing = candidate;
          }
          let node: LexicalNode;
          if (existing && !kept.has(existing)) {
            kept.add(existing);
            node = $syncNode(existing, data);
          } else node = $parseSerializedNode(data);
          if (tail) {
            if (!tail.getNextSibling()?.is(node)) tail.insertAfter(node);
          } else if (!node.is(nodes[0])) nodes[0].insertBefore(node);
          tail = node;
          placed.push(node);
        });
        for (const node of nodes) if (!kept.has(node) && node.isAttached()) node.remove();
        this.lastReplace = { keys: placed.map((node) => node.getKey()), source: tag };
        after?.(placed.map((node) => node.getLatest()));
      },
      { discrete: true, tag: [merge ? HISTORY_MERGE_TAG : HISTORY_PUSH_TAG, tag] },
    );
    this.lastEdit = { count: children.length, ids: ids.join(','), source, time: now };
  }

  /**
   * Moves the rows `ids` (in document order) before the row `beforeId`, or to the end. The
   * nodes move, keeping their keys and ids, so a collaboration binding records a move.
   */
  move(ids: string[], beforeId: string | null) {
    const keys = ids.map((id) => this.rows.find((row) => row.id === id)?.key);
    const before = beforeId === null ? null : this.rows.find((row) => row.id === beforeId)?.key;
    if (keys.some((key) => !key) || before === undefined || (before && keys.includes(before)))
      return false;
    this.editor.update(
      () => {
        const nodes = keys.map((key) => $getNodeByKey(key!)!);
        const anchor = before ? $getNodeByKey(before) : null;
        for (const node of nodes) {
          if (anchor) anchor.insertBefore(node);
          else $getRoot().append(node);
        }
      },
      { discrete: true, tag: HISTORY_PUSH_TAG },
    );
    return true;
  }

  dispose() {
    this.stopTransform();
    this.stopTextCache();
    this.unsubscribe();
  }
}
