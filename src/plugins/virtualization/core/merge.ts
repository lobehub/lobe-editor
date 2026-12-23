import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $parseSerializedNode,
  type LexicalNode,
  SKIP_DOM_SELECTION_TAG,
} from 'lexical';

import type { Slot } from './layout';
import type { EditorRecycler } from './recycler';
import { VIRTUAL_BIND_TAG as BIND_TAG } from './tags';

function caretFromPoint(x: number, y: number) {
  const position = document.caretPositionFromPoint?.(x, y);
  if (position) return { node: position.offsetNode, offset: position.offset };
  const range = document.caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : null;
}

function $topLevel(node: LexicalNode | null) {
  while (node?.getParent() && node.getParent()!.getType() !== 'root') node = node.getParent();
  return node?.getParent() ? node : null;
}

/**
 * Selections and joins across blocks: one island is extended over the contiguous rows a selection
 * spans (Shift+Arrow at its edge, a drag or Shift+click past it, Backspace/Delete at a block
 * edge), up to `selectionMergeLimit` rows, and split back to the row holding the caret once the
 * selection collapses. The rows it takes over are released by the islands that rendered them.
 */
export class IslandMerge {
  private splitting = new Set<number>();
  private drag?: { slot: Slot; y: number };

  constructor(
    private readonly host: EditorRecycler,
    /** The slot whose island holds the caret. */
    private readonly owner: () => number | undefined,
  ) {
    host.canvas.addEventListener('pointerdown', this.onPointerDown);
  }

  /** Extend the island of `slot` over the rows up to `toIndex`; false past the merge limit. */
  extendIsland(slot: Slot, toIndex: number, sync = false) {
    const { host } = this;
    const island = host.island(slot);
    const editor = island.kernel.getLexicalEditor();
    const first = slot.index;
    const last = first + island.ids.length - 1;
    const target = Math.max(0, Math.min(toIndex, host.rows.length - 1));
    if (target >= first && target <= last) return true;
    if (!editor) return false;
    const backward = target < first;
    const added = backward ? host.rows.slice(target, first) : host.rows.slice(last + 1, target + 1);
    if (island.ids.length + added.length > (host.options.selectionMergeLimit ?? 200)) return false;
    const addedIds = new Set(added.map((row) => row.id));
    const holders = host.pool.slots.filter(
      (other) => other !== slot && host.islands.get(other.id)?.ids.some((id) => addedIds.has(id)),
    );
    if (
      holders.some((other) => host.islands.get(other.id)!.kernel.getLexicalEditor()?.isComposing())
    )
      return false;
    for (const other of holders) {
      other.beforeRelease?.();
      other.active = false;
      host.islands.get(other.id)!.generation = -1;
    }
    island.ids = backward ? [...addedIds, ...island.ids] : [...island.ids, ...addedIds];
    if (backward) slot.index = target;
    island.data = host.islandData(island.ids);
    editor.update(
      () => {
        const nodes = added.map((row) => $parseSerializedNode(row.data));
        const head = $getRoot().getFirstChild();
        if (backward && head) nodes.forEach((node) => head.insertBefore(node));
        else $getRoot().append(...nodes);
      },
      { discrete: true, tag: [BIND_TAG, SKIP_DOM_SELECTION_TAG] },
    );
    host.refresh(false);
    host.publish(sync);
    host.queueMeasure();
    return true;
  }

  extendForKey(slot: Slot, key: 'down' | 'left' | 'right' | 'up') {
    const island = this.host.island(slot);
    const editor = island.kernel.getLexicalEditor();
    if (!editor) return false;
    const forward = key === 'down' || key === 'right';
    const atEdge = editor.getEditorState().read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return false;
      const root = $getRoot();
      const focus = selection.focus.getNode();
      if (key === 'up' || key === 'down')
        return $topLevel(focus)?.is(forward ? root.getLastChild() : root.getFirstChild()) ?? false;
      const edge = forward ? root.getLastDescendant() : root.getFirstDescendant();
      return (
        !!edge &&
        focus.is(edge) &&
        selection.focus.offset === (forward ? edge.getTextContentSize() : 0)
      );
    });
    const index = forward ? slot.index + island.ids.length : slot.index - 1;
    if (!atEdge || index < 0 || index >= this.host.rows.length) return false;
    // Not handled: the editor then moves the focus into the rows just added.
    this.extendIsland(slot, index);
    return false;
  }

  /** Back to one row (the one holding the caret) once a multi-row selection collapsed. */
  splitIsland(slot: Slot) {
    const { host } = this;
    const island = host.islands.get(slot.id);
    const editor = island?.kernel.getLexicalEditor();
    if (!island || !editor || island.ids.length < 2) return;
    const keep = editor.getEditorState().read(() => {
      const selection = $getSelection();
      const node = $topLevel($isRangeSelection(selection) ? selection.focus.getNode() : null);
      return node?.getIndexWithinParent() ?? 0;
    });
    const id = island.ids[keep] ?? island.ids[0];
    island.ids = [id];
    slot.index = host.indexOf(id)!;
    island.data = host.islandData(island.ids);
    editor.update(
      () =>
        $getRoot()
          .getChildren()
          .forEach((node, i) => {
            if (i !== keep) node.remove();
          }),
      { discrete: true, tag: BIND_TAG },
    );
    host.refresh(false);
    host.publish();
    host.queueMeasure();
  }

  queueSplit(slot: Slot) {
    if (this.splitting.has(slot.id)) return;
    this.splitting.add(slot.id);
    requestAnimationFrame(() => {
      this.splitting.delete(slot.id);
      const island = this.host.islands.get(slot.id);
      const editor = island?.kernel.getLexicalEditor();
      if (!slot.active || !island || !editor || editor.isComposing()) return;
      const live = window.getSelection();
      const root = editor.getRootElement();
      if (live && !live.isCollapsed && live.anchorNode && root?.contains(live.anchorNode)) return;
      const collapsed = editor.getEditorState().read(() => {
        const selection = $getSelection();
        return selection === null || ($isRangeSelection(selection) && selection.isCollapsed());
      });
      if (collapsed) this.splitIsland(slot);
    });
  }

  /** Backspace at a block's start / Delete at its end: pull the neighbour row into the island. */
  joinNeighbor(slot: Slot, backward: boolean) {
    const { host } = this;
    const island = host.island(slot);
    const editor = island.kernel.getLexicalEditor();
    const index = backward ? slot.index - 1 : slot.index + island.ids.length;
    const row = host.rows[index];
    if (!row || !editor) return false;
    for (const other of host.pool.slots)
      if (other !== slot && host.islands.get(other.id)?.ids.includes(row.id)) {
        other.beforeRelease?.();
        other.active = false;
        host.islands.get(other.id)!.generation = -1;
      }
    island.ids = backward ? [row.id, ...island.ids] : [...island.ids, row.id];
    if (backward) slot.index = index;
    editor.update(
      () => {
        const node = $parseSerializedNode(row.data);
        if (backward) $getRoot().getFirstChild()!.insertBefore(node);
        else $getRoot().append(node);
        const selection = $getSelection();
        if ($isRangeSelection(selection)) selection.deleteCharacter(backward);
      },
      { discrete: true },
    );
    return true;
  }

  private onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || this.host.options.editable !== true) return;
    const { host } = this;
    const target = host.pool.slots.find(
      (item) => item.active && item.element?.contains(event.target as Node),
    );
    if (!target) return;
    const owner = host.pool.slots.find((item) => item.active && item.id === this.owner());
    const slot = event.shiftKey && owner && owner !== target ? owner : target;
    const root = host.island(slot).kernel.getLexicalEditor()?.getRootElement();
    if (!root) return;
    if (slot !== target) {
      event.preventDefault();
      this.extendToPoint(slot, root, event.clientX, event.clientY);
    } else if ((event.target as Element).closest?.('[contenteditable]') !== root) return;
    this.drag = { slot, y: event.clientY };
    document.addEventListener('pointermove', this.onPointerMove);
    document.addEventListener('pointerup', this.endDrag);
    document.addEventListener('pointercancel', this.endDrag);
  };

  private onPointerMove = (event: PointerEvent) => {
    if (!this.drag) return;
    if (!(event.buttons & 1)) return this.endDrag();
    this.drag.y = event.clientY;
    this.dragTo(event.clientY);
  };

  /** Called on scroll too, so a drag held at the viewport edge keeps extending. */
  dragTo(clientY = this.drag?.y) {
    const slot = this.drag?.slot;
    if (!slot?.active || clientY === undefined) return;
    const index = this.host.rowAt(clientY);
    if (index < slot.index || index >= slot.index + this.host.island(slot).ids.length)
      this.extendIsland(slot, index, true);
  }

  private endDrag = () => {
    this.drag = undefined;
    document.removeEventListener('pointermove', this.onPointerMove);
    document.removeEventListener('pointerup', this.endDrag);
    document.removeEventListener('pointercancel', this.endDrag);
  };

  private extendToPoint(slot: Slot, root: HTMLElement, x: number, y: number) {
    if (!this.extendIsland(slot, this.host.rowAt(y), true)) return;
    const selection = window.getSelection();
    const caret = caretFromPoint(x, y);
    if (
      selection?.anchorNode &&
      root.contains(selection.anchorNode) &&
      caret &&
      root.contains(caret.node)
    )
      selection.extend(caret.node, caret.offset);
  }

  dispose() {
    this.host.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.endDrag();
  }
}
