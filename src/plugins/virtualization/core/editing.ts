import {
  $createRangeSelection,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $setSelection,
  COLLABORATION_TAG,
  HISTORY_MERGE_TAG,
  type LexicalEditor,
  type LexicalNode,
  SKIP_DOM_SELECTION_TAG,
  SKIP_SCROLL_INTO_VIEW_TAG,
  type UpdateListenerPayload,
} from 'lexical';

import type { IEditorKernel } from '@/types';

import type { SerializedBlock } from '../utils/serialize';
import { registerBlankPress } from './blank-press';
import { VIRTUAL_ISLAND_TAG_PREFIX } from './document';
import { DocumentSelection } from './document-selection';
import { relayDocumentServices } from './document-services';
import { bindTags } from './island';
import { type CaretColumn, placeAtColumn, registerIslandKeys } from './keys';
import type { Slot } from './layout';
import { IslandMerge } from './merge';
import { mergeBlocks } from './merge-blocks';
import { $fromBlockPoint, $toBlockPoint, type BlockPoint } from './points';
import type { EditorRecycler, Island } from './recycler';
import { $syncChildren } from './sync';
import { VIRTUAL_BIND_TAG as BIND_TAG, VIRTUAL_SELECTION_TAG } from './tags';

/** Nothing has the focus: the element that had it (an island) went away. */
const focusLost = () => !document.activeElement || document.activeElement === document.body;

const clearTopLevelId = (data: SerializedBlock) => {
  if (!data.$?.properties) return;
  delete data.$.properties.nodeId;
  delete data.id;
};

interface SelectionPoints {
  anchor: BlockPoint;
  focus: BlockPoint;
  format: number;
  style: string;
}

function $readSelection(): SelectionPoints | null {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return null;
  const anchor = $toBlockPoint(selection.anchor);
  const focus = $toBlockPoint(selection.focus);
  return anchor && focus
    ? { anchor, focus, format: selection.format, style: selection.style }
    : null;
}

/** Selects `points` with block indices resolved through `topOf`; false when they do not fit. */
function $applySelection(points: SelectionPoints, topOf: (block: number) => LexicalNode | null) {
  const anchor = $fromBlockPoint(topOf(points.anchor.block), points.anchor);
  const focus = $fromBlockPoint(topOf(points.focus.block), points.focus);
  if (!anchor || !focus) return false;
  const current = $getSelection();
  if (
    $isRangeSelection(current) &&
    current.anchor.key === anchor.key &&
    current.anchor.offset === anchor.offset &&
    current.focus.key === focus.key &&
    current.focus.offset === focus.offset
  )
    return true;
  const selection = $createRangeSelection();
  selection.anchor.set(anchor.key, anchor.offset, anchor.type);
  selection.focus.set(focus.key, focus.offset, focus.type);
  selection.format = points.format;
  selection.style = points.style;
  $setSelection(selection);
  return true;
}

/**
 * Editing on the virtualized surface. Each island writes its edits back to the document editor
 * (`VirtualDocument.replace`), which stays the single source of truth: history, node ids,
 * collaboration bindings and document-level plugins all run there. The island holding the caret
 * mirrors its selection into the document editor, so document-level plugins (a slash menu, a
 * toolbar, collaboration presence) act on the right place; a document change made there (an
 * undo, an inserted block) moves the caret back into the island. Selections and joins across
 * blocks extend one island over the rows they span (up to `selectionMergeLimit`), and split it
 * again once the selection collapses.
 */
export class IslandEditing {
  private owner?: number;
  readonly merge: IslandMerge;
  /** Cmd+A: the whole document selected in the document editor. */
  readonly all: DocumentSelection;
  /** Read-only islands keep their own UI state (a collapsed section) per row until it changes. */
  private local = new Map<string, { base: string; data: SerializedBlock[] }>();

  private stopBlankPress: () => void;

  constructor(private readonly host: EditorRecycler) {
    host.canvas.addEventListener('focusin', this.onFocusIn);
    this.stopBlankPress = registerBlankPress(host);
    this.merge = new IslandMerge(host, () => this.owner);
    this.all = new DocumentSelection(host);
  }

  get editable() {
    return this.host.options.editable === true;
  }

  tagOf(slot: Slot) {
    return `${VIRTUAL_ISLAND_TAG_PREFIX}${slot.id}`;
  }

  /** The island of `slot` holds the caret: it stays mounted while the reader scrolls away. */
  ownsSelection(slot: Slot) {
    if (slot.id !== this.owner) return false;
    const editor = this.host.islands.get(slot.id)?.kernel.getLexicalEditor();
    return !!editor && editor.getEditorState().read(() => $getSelection() !== null);
  }

  /** The island-local content to show for `rows` instead of the document's, if any. */
  localData(rows: Array<{ id: string }>, data: string) {
    if (rows.length !== 1) return null;
    const saved = this.local.get(rows[0].id);
    if (!saved) return null;
    if (saved.base === data) return saved.data;
    this.local.delete(rows[0].id);
    return null;
  }

  attach(slot: Slot, island: Island, editor: LexicalEditor) {
    const { host } = this;
    const relay = host.masterKernel?.getLexicalEditor()
      ? (island.kernel as IEditorKernel).relayHighCommands?.(host.masterKernel as IEditorKernel)
      : undefined;
    if (relay) island.release.push(relay);
    island.release.push(
      this.all.register(editor),
      relayDocumentServices(host, island, editor),
      editor.registerUpdateListener((payload) => this.onIslandUpdate(slot, island, payload)),
      registerIslandKeys(host, this, slot, island, editor),
      editor.registerRootListener((root, previous) => {
        previous?.removeEventListener('compositionend', onCompositionEnd);
        root?.addEventListener('compositionend', onCompositionEnd);
      }),
    );
    // A document change that arrived mid-composition binds once the composition ends.
    function onCompositionEnd() {
      if (!island.deferred) return;
      queueMicrotask(() => {
        host.refresh(false);
        host.publish();
      });
    }
  }

  private onIslandUpdate(
    slot: Slot,
    island: Island,
    { dirtyElements, dirtyLeaves, editorState, tags }: UpdateListenerPayload,
  ) {
    if (island.loading || !island.ids.length || tags.has(BIND_TAG)) return;
    // While the whole document is selected, the document editor's selection is that, not the island's.
    const mirror = this.editable && !tags.has(VIRTUAL_SELECTION_TAG) && !this.all.active;
    let mirrored = false;
    if (dirtyElements.size || dirtyLeaves.size) {
      const children = editorState.toJSON().root.children as SerializedBlock[];
      if (JSON.stringify(children) !== island.data) {
        if (this.editable) {
          // The selection goes into the same document update as the edit: one commit per keystroke.
          const points = mirror && slot.id === this.owner ? editorState.read($readSelection) : null;
          mirrored = this.writeBack(slot, island, children, tags.has(HISTORY_MERGE_TAG), points);
        } else if (island.ids.length === 1)
          this.local.set(island.ids[0], { base: island.data, data: children });
      }
    }
    // After the write-back: Enter adds a row (and its id) to this island, which splits off before
    // the next keystroke rather than during it.
    if (island.ids.length > 1) this.merge.queueSplit(slot);
    if (mirror && !mirrored) this.mirrorSelection(slot, island);
  }

  /** Writes the island's blocks back; true when `points` were selected in the same update. */
  private writeBack(
    slot: Slot,
    island: Island,
    children: SerializedBlock[],
    merge: boolean,
    points: SelectionPoints | null,
  ): boolean {
    const { host } = this;
    // A top-level block carrying the id of another row (or of a sibling) is new: the document
    // editor mints its id. Nested duplicates are repaired there too, against the whole document.
    const used = new Set<string>();
    for (const data of children) {
      const id = data.$?.properties?.nodeId;
      if (!id) continue;
      if (used.has(id) || (host.indexOf(id) !== undefined && !island.ids.includes(id)))
        clearTopLevelId(data);
      else used.add(id);
    }
    // A document change the island has not bound yet (it arrived during an IME composition) is
    // kept: the island's edit is merged onto the document's current rows, not written over them.
    const current = host.islandData(island.ids);
    const shown = JSON.stringify(children);
    const send =
      current === island.data || !island.data
        ? children
        : mergeBlocks(JSON.parse(island.data), children, JSON.parse(current));
    let selected = false;
    try {
      host.document.replace(
        island.ids,
        send,
        String(slot.id),
        merge,
        points
          ? (placed) => (selected = $applySelection(points, (b) => placed[b] ?? null))
          : undefined,
      );
    } catch {
      // The rows moved under the island (a concurrent change): show the document's rows again.
      island.generation = -1;
      host.publish();
      return false;
    }
    // Bring the ids the document editor minted (and any repair, or a merged remote change) back
    // into the island; while it composes, it keeps showing its own content until the end.
    const data = host.islandData(island.ids);
    const editor = island.kernel.getLexicalEditor();
    if (data === shown || !editor) {
      island.data = data;
      return selected;
    }
    if (editor.isComposing()) {
      island.data = shown;
      island.rows = undefined;
      island.deferred = true;
      return selected;
    }
    island.data = data;
    editor.update(() => void $syncChildren($getRoot(), JSON.parse(data)), {
      tag: bindTags(editor),
    });
    return selected;
  }

  /** Copy the island's selection into the document editor (same blocks, same child paths). */
  private mirrorSelection(slot: Slot, island: Island) {
    const editor = island.kernel.getLexicalEditor();
    if (!editor || slot.id !== this.owner) return;
    const points = editor.getEditorState().read($readSelection);
    if (!points) return;
    const keys = island.ids.map((id) => this.host.rows[this.host.indexOf(id) ?? -1]?.key);
    this.host.master.update(
      () =>
        void $applySelection(points, (block) => (keys[block] ? $getNodeByKey(keys[block]!) : null)),
      { discrete: true, tag: [VIRTUAL_SELECTION_TAG, HISTORY_MERGE_TAG, SKIP_DOM_SELECTION_TAG] },
    );
  }

  /**
   * After a document change that no island wrote (an undo, a block inserted from a menu), put
   * the caret where the document editor's selection now is, in the island that renders it.
   */
  afterDocumentChange(source: string | undefined, tags: Set<string>) {
    if (!this.editable || source || tags.has(COLLABORATION_TAG) || this.owner === undefined) return;
    this.followDocumentSelection();
  }

  /** Mount the block holding the document editor's selection and put the caret there. */
  followDocumentSelection() {
    const { host } = this;
    const points = host.master.getEditorState().read($readSelection);
    if (!points) return this.followDocumentRange();
    const anchorRow = host.rows[points.anchor.block];
    const focusRow = host.rows[points.focus.block];
    if (!anchorRow || !focusRow) return;
    const slot = host.pool.slots.find(
      (item) => item.active && host.islands.get(item.id)?.ids.includes(anchorRow.id),
    );
    const island = slot && host.islands.get(slot.id);
    if (!slot || !island || !island.ids.includes(focusRow.id)) {
      this.focusBlock(points.anchor.block, false, true, points);
      return;
    }
    // The island that had the focus may be gone (its block was deleted): keep it on the page.
    // Focus elsewhere (a field outside the page) is left alone.
    const root = island.kernel.getRootElement();
    if (root && focusLost()) root.focus({ preventScroll: true });
    this.selectIn(slot, island, points);
  }

  /**
   * The document editor's selection is on its root: an undo restored a whole-document selection
   * (select the document again, keeping the focus on the page), or the document was emptied (put
   * the caret in the block left).
   */
  private followDocumentRange() {
    const { host } = this;
    const onRoot = host.master.getEditorState().read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection) || selection.anchor.key !== 'root') return null;
      return { collapsed: selection.isCollapsed(), offset: selection.anchor.offset };
    });
    if (!onRoot) return;
    // A caret between blocks (the document was emptied): into the block there.
    if (onRoot.collapsed)
      return this.focusBlock(Math.min(onRoot.offset, host.rows.length - 1), false, true);
    const slot =
      host.pool.slots.find((item) => item.active && item.id === this.owner) ??
      host.pool.slots.find((item) => item.active && host.islands.get(item.id)?.ids.length);
    const root = slot && host.islands.get(slot.id)?.kernel.getRootElement();
    if (root && focusLost()) root.focus({ preventScroll: true });
    this.all.restore();
  }

  private selectIn(slot: Slot, island: Island, points: SelectionPoints) {
    const editor = island.kernel.getLexicalEditor();
    if (!editor) return;
    const ids = island.ids;
    const local = {
      ...points,
      anchor: { ...points.anchor, block: ids.indexOf(this.host.rows[points.anchor.block].id) },
      focus: { ...points.focus, block: ids.indexOf(this.host.rows[points.focus.block].id) },
    };
    this.owner = slot.id;
    editor.update(() => void $applySelection(local, (block) => $getRoot().getChildAtIndex(block)), {
      discrete: true,
      tag: VIRTUAL_SELECTION_TAG,
    });
  }

  /** Mount row `index` and put the caret at its start (or end, or at `points`). */
  focusBlock(
    index: number,
    end = false,
    scroll = true,
    points?: SelectionPoints,
    column?: CaretColumn,
  ) {
    const { host } = this;
    if (index < 0 || index >= host.rows.length) return;
    const find = () => {
      const id = host.rows[index]?.id;
      const slot = host.pool.slots.find(
        (item) => item.active && host.islands.get(item.id)?.ids.includes(id),
      );
      return slot ? { island: host.islands.get(slot.id)!, slot } : null;
    };
    const focus = () => {
      const found = find();
      const editor = found?.island.kernel.getLexicalEditor();
      if (!found || !editor) return;
      // Lexical writes a DOM selection into an unfocused root without focusing it.
      editor.getRootElement()?.focus({ preventScroll: true });
      this.owner = found.slot.id;
      if (points) return this.selectIn(found.slot, found.island, points);
      const position = found.island.ids.indexOf(host.rows[index].id);
      if (column) return placeAtColumn(editor, position, column, end);
      editor.update(
        () => {
          const node = $getRoot().getChildAtIndex(position);
          if (end) node?.selectEnd();
          else node?.selectStart();
        },
        { tag: scroll ? undefined : SKIP_SCROLL_INTO_VIEW_TAG },
      );
    };
    if (find()) return focus();
    if (scroll) host.scrollTo(index);
    requestAnimationFrame(focus);
  }

  private onFocusIn = (event: FocusEvent) => {
    const slot = this.host.pool.slots.find((item) => item.element?.contains(event.target as Node));
    if (slot) this.owner = slot.id;
  };

  /** Called on scroll, so a drag held at the viewport edge keeps extending. */
  dragTo() {
    this.merge.dragTo();
  }

  dispose() {
    this.host.canvas.removeEventListener('focusin', this.onFocusIn);
    this.stopBlankPress();
    this.merge.dispose();
    this.all.dispose();
  }
}
