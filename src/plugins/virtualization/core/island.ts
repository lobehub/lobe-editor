import {
  $getRoot,
  $isElementNode,
  $setSelection,
  type LexicalEditor,
  type LexicalNode,
  type SerializedEditorState,
  SKIP_DOM_SELECTION_TAG,
} from 'lexical';

import { setEditorStateAsStored } from '@/editor-kernel/utils';
import { $getNodeId } from '@/plugins/common/node/node-id';
import type { IEditor } from '@/types';

import type { SerializedBlock } from '../utils/serialize';
import type { DocumentRow } from './document';
import type { Slot } from './layout';
import type { EditorRecycler } from './recycler';
import { $syncChildren } from './sync';
import { VIRTUAL_BIND_TAG } from './tags';

export interface Island {
  /** JSON of the rows bound into the island, to skip a rebind to the same content. */
  data: string;
  /** A document change arrived while the island was composing (IME): bind once it ends. */
  deferred: boolean;
  generation: number;
  /**
   * The row ids the island renders, in order. An island holds one row, or the contiguous rows a
   * selection spans while it is extended across blocks.
   */
  ids: string[];
  /** The island editor: a lobe-editor Kernel with the document editor's plugins. */
  kernel: IEditor;
  /** True while the recycler itself loads rows into the island. */
  loading: boolean;
  /** Cleanups of the listeners the recycler registered on the island editor. */
  release: Array<() => void>;
  /** The document rows last bound (or confirmed current): unchanged rows skip the comparison. */
  rows?: DocumentRow[];
  /** The last document change was this island's own write-back: its content is already current. */
  source: boolean;
}

/** The island of `slot`, created (with the recycler's listeners attached once it initializes) on first use. */
export function islandOf(host: EditorRecycler, slot: Slot): Island {
  let island = host.islands.get(slot.id);
  if (!island) {
    const created: Island = {
      data: '',
      deferred: false,
      generation: -1,
      ids: [],
      kernel: host.createIsland(),
      loading: false,
      release: [],
      source: false,
    };
    island = created;
    host.islands.set(slot.id, created);
    const attach = (editor: LexicalEditor) => host.editing.attach(slot, created, editor);
    const existing = created.kernel.getLexicalEditor();
    if (existing) attach(existing);
    else {
      created.kernel.on('initialized', attach);
      created.release.push(() => created.kernel.off('initialized', attach));
    }
  }
  return island;
}

/** Update tags of a bind into `editor`: no DOM selection write unless the DOM selection is there. */
export function bindTags(editor: LexicalEditor): string[] {
  const root = editor.getRootElement();
  const anchor = typeof document === 'undefined' ? null : document.getSelection()?.anchorNode;
  return root && anchor && root.contains(anchor)
    ? [VIRTUAL_BIND_TAG]
    : [VIRTUAL_BIND_TAG, SKIP_DOM_SELECTION_TAG];
}

/** An unbound island holds one empty paragraph: Lexical rejects an empty root. */
const EMPTY_BLOCK: SerializedBlock = {
  children: [],
  direction: null,
  format: '',
  indent: 0,
  textFormat: 0,
  textStyle: '',
  type: 'paragraph',
  version: 1,
};

const rootJson = (children: SerializedBlock[]): SerializedEditorState => ({
  root: { children, direction: null, format: '', indent: 0, type: 'root', version: 1 },
});

/**
 * Load the slot's rows into its island when they or their content changed. A newly bound row
 * is loaded as stored (no transform runs, so the island keeps the document's node ids as they
 * are); a change to the rows it already shows is synced in place, keeping node keys, the caret
 * and mounted decorators (a CodeMirror editor, a chart).
 */
export function bindIsland(host: EditorRecycler, slot: Slot) {
  const island = host.island(slot);
  const editor = island.kernel.getLexicalEditor();
  if (!editor || !host.rows[slot.index]) return;
  const rebound = island.generation !== slot.generation || !island.ids.length;
  if (rebound) island.ids = [host.rows[slot.index].id];
  const rows = island.ids
    .map((id) => host.rows[host.indices.get(id) ?? -1])
    .filter((row): row is DocumentRow => !!row);
  if (!rows.length) return;
  // The document keeps a row object while its block is unchanged: no need to serialize it again.
  if (
    !rebound &&
    !island.deferred &&
    island.rows?.length === rows.length &&
    rows.every((row, i) => row === island.rows![i])
  )
    return;
  island.rows = rows;
  const data = JSON.stringify(rows.map((row) => row.data));
  // The island's own write-back: its content is current, unless it holds back a document change
  // until its IME composition ends (then island.data is what it shows, and the change binds later).
  if (!rebound && island.source && !island.deferred) {
    island.source = false;
    island.data = data;
    return;
  }
  island.source = false;
  if (!rebound && data === island.data) return;
  if (!rebound && editor.isComposing()) {
    island.deferred = true;
    return;
  }
  island.generation = slot.generation;
  island.data = data;
  island.deferred = false;
  island.loading = true;
  try {
    if (rebound) {
      const local = host.editing.localData(rows, data);
      setEditorStateAsStored(
        editor,
        editor.parseEditorState(rootJson(local ?? rows.map((row) => row.data))),
        { tag: VIRTUAL_BIND_TAG },
      );
    } else
      editor.update(
        () =>
          void $syncChildren(
            $getRoot(),
            rows.map((row) => row.data),
          ),
        // Lexical would write the island's selection to the DOM, pulling the caret out of the
        // island the user is typing in; only the island holding the DOM selection may set it.
        { discrete: true, tag: bindTags(editor) },
      );
  } finally {
    island.loading = false;
  }
  host.queueMeasure();
}

/**
 * Heading ids from the document editor's slugs: islands do not compute anchors themselves, since
 * one block cannot deduplicate slugs against the rest of the document.
 */
export function applyIslandAnchors(host: EditorRecycler, slot: Slot) {
  const anchorOf = host.anchorOf;
  const editor = host.islands.get(slot.id)?.kernel.getLexicalEditor();
  if (!anchorOf || !editor) return;
  editor.getEditorState().read(() => {
    const visit = (node: LexicalNode) => {
      if (node.getType() === 'heading') {
        const element = editor.getElementByKey(node.getKey());
        const id = $getNodeId(node);
        const slug = id ? anchorOf(id) : null;
        if (element && slug && element.id !== slug) element.id = slug;
        else if (element && !slug && element.id) element.removeAttribute('id');
        return;
      }
      if ($isElementNode(node)) node.getChildren().forEach(visit);
    };
    visit($getRoot());
  });
}

/** Empty an island that left the viewport and is not preserved, so it holds no decorators. */
export function unbindIsland(host: EditorRecycler, slot: Slot) {
  const island = host.islands.get(slot.id);
  const editor = island?.kernel.getLexicalEditor();
  island && (island.generation = -1);
  if (!island || !editor || !island.ids.length) return;
  island.ids = [];
  island.data = '';
  island.rows = undefined;
  island.loading = true;
  try {
    setEditorStateAsStored(editor, editor.parseEditorState(rootJson([EMPTY_BLOCK])), {
      tag: VIRTUAL_BIND_TAG,
    });
    editor.update(() => $setSelection(null), { discrete: true, tag: VIRTUAL_BIND_TAG });
  } finally {
    island.loading = false;
  }
}

/** The element of a block rendered by a mounted island, with that island's editor. */
export function mountedBlockOf(host: EditorRecycler, id: string) {
  for (const slot of host.pool.slots) {
    const island = slot.active ? host.islands.get(slot.id) : undefined;
    const position = island?.ids.indexOf(id) ?? -1;
    const editor = island?.kernel.getLexicalEditor();
    if (!editor || position < 0) continue;
    const element = editor.getEditorState().read(() => {
      const node = $getRoot().getChildAtIndex(position);
      return node && editor.getElementByKey(node.getKey());
    });
    return element ? { editor, element } : null;
  }
  return null;
}
