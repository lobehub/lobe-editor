import {
  $getRoot,
  $isElementNode,
  CLEAR_HISTORY_COMMAND,
  type LexicalEditor,
  type LexicalNode,
  type SerializedEditorState,
} from 'lexical';
import { flushSync } from 'react-dom';

import { setEditorStateAsStored } from '@/editor-kernel/utils';
import { $getNodeId } from '@/plugins/common/node/node-id';
import type { IEditor } from '@/types';

import type { EditorVirtualizationOptions } from '../types';
import type { SerializedBlock } from '../utils/serialize';
import { type DocumentRow, VirtualDocument } from './document';
import { relayDocumentServices } from './document-services';
import {
  type BlockMetrics,
  estimateHeight,
  HeightIndex,
  occupiedHeight,
  type Slot,
  TypePool,
} from './layout';
import { PreserveNodeManager } from './preserve';
import {
  findAnchorIndex,
  getCanvasTop,
  getScrollTop,
  getViewportHeight,
  mountOrderedSlot,
  resolveScrollContainer,
  setScrollTop,
} from './viewport';

/** Update tag of the island loads: listeners can tell a recycler bind from other updates. */
export const VIRTUAL_BIND_TAG = 'virtual-bind';

export interface Island {
  /** JSON of the rows bound into the island, to skip a rebind to the same content. */
  data: string;
  generation: number;
  /** The row ids the island renders, in order. Read-only islands hold one row. */
  ids: string[];
  /** The island editor: a lobe-editor Kernel with the document editor's plugins. */
  kernel: IEditor;
  /** Stops reading the document editor's services (see `relayDocumentServices`). */
  release?: () => void;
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
 * Renders a long read-only document by mounting only the top-level blocks near the viewport, each
 * in an island editor (a Kernel) recycled by block type. The document editor holds the whole tree
 * without DOM; rows that are not mounted are placed by estimated height until measured.
 *
 * Islands load their rows as stored: no transform runs, so an island never mints, repairs or
 * rewrites node ids. Id normalization stays with the document editor, which sees every block.
 */
export class EditorRecycler {
  readonly document: VirtualDocument;
  readonly pool = new TypePool();
  readonly islands = new Map<number, Island>();
  readonly viewport: HTMLElement | Window;
  readonly preserve: PreserveNodeManager;
  heights: HeightIndex;
  /** Bumped on every published change of the mounted set or layout. */
  revision = 0;
  private indices = new Map<string, number>();
  private listeners = new Set<() => void>();
  private observer: ResizeObserver;
  private frame = 0;
  private dead = false;
  private width: number;
  private metrics = new Map<string, BlockMetrics>();
  private previousIds: string[] = [];

  constructor(
    readonly master: LexicalEditor,
    readonly canvas: HTMLElement,
    readonly options: EditorVirtualizationOptions,
    private readonly createIsland: () => IEditor,
    /** The document-wide anchor slug of a heading, by nodeId (set as the heading element's id). */
    private readonly anchorOf?: (nodeId: string) => string | null,
  ) {
    if (
      options.overscan !== undefined &&
      (!Number.isFinite(options.overscan) || options.overscan < 0)
    )
      throw new Error('Virtual editor overscan must be a nonnegative number');
    this.viewport = resolveScrollContainer(canvas, options.scrollContainer);
    this.preserve = new PreserveNodeManager(options.preserveCapacity ?? 32, (id) => {
      this.pool.slots.find((slot) => slot.id === id)?.beforeRelease?.();
    });
    this.document = new VirtualDocument(master);
    this.indices = new Map(this.rows.map((row, index) => [row.id, index]));
    this.width = canvas.clientWidth;
    try {
      this.heights = this.buildHeights();
    } catch (error) {
      this.document.dispose();
      throw error;
    }
    canvas.style.height = `${this.heights.total}px`;
    this.previousIds = this.rows.map((row) => row.id);
    this.document.onChange = () => this.reconcileDocument();
    this.observer = new ResizeObserver(() => this.queueMeasure());
    this.observer.observe(canvas);
    if (this.viewport instanceof HTMLElement) this.observer.observe(this.viewport);
    this.viewport.addEventListener('scroll', this.onScroll, { passive: true });
    window.addEventListener('resize', this.onScroll);
    document.addEventListener('selectionchange', this.onSelectionChange);
    this.refresh(false);
  }

  get rows(): DocumentRow[] {
    return this.document.rows;
  }
  get scrollTop() {
    return getScrollTop(this.viewport);
  }
  /** True while a measurement is queued for the next frame. */
  get measuring() {
    return this.frame !== 0;
  }
  indexOf(id: string) {
    return this.indices.get(id);
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private canvasTop() {
    return getCanvasTop(this.canvas, this.viewport);
  }
  private buildHeights() {
    return new HeightIndex(this.rows.map((row) => this.estimate(row.data)));
  }
  private estimate(data: SerializedBlock) {
    const height =
      this.options.estimateBlockHeight?.(data, this.width) ?? estimateHeight(data, this.width);
    if (!Number.isFinite(height) || height <= 0)
      throw new Error('Virtual editor estimated height must be positive and finite');
    return Math.max(24, height);
  }

  private reconcileDocument() {
    if (this.dead) return;
    const anchor = this.anchor();
    const previous = new Map(this.previousIds.map((id, index) => [id, this.heights.values[index]]));
    if (
      this.rows.length !== this.previousIds.length ||
      this.rows.some((row, i) => row.id !== this.previousIds[i])
    )
      this.heights = new HeightIndex(
        this.rows.map((row) => previous.get(row.id) ?? this.estimate(row.data)),
      );
    const indices = new Map(this.rows.map((row, index) => [row.id, index]));
    this.indices = indices;
    for (const id of this.metrics.keys()) if (!indices.has(id)) this.metrics.delete(id);
    // Islands follow their row by id; an island whose row is gone is dropped.
    this.pool.slots = this.pool.slots.filter((slot) => {
      const island = this.islands.get(slot.id);
      if (!island?.ids.length) return true;
      const index = indices.get(island.ids[0]);
      if (index !== undefined) {
        slot.index = index;
        slot.pool = this.rows[index].pool;
        return true;
      }
      slot.beforeRelease?.();
      this.dropIsland(slot.id);
      this.pool.disposed++;
      return false;
    });
    this.previousIds = this.rows.map((row) => row.id);
    this.restore(anchor);
    this.refresh(false);
    // A changed row rebinds in its next commit, so always publish.
    this.publish();
    this.queueMeasure();
  }

  private publish(sync = true) {
    if (this.dead || !this.listeners.size) return;
    this.revision++;
    const notify = () => this.listeners.forEach((listener) => listener());
    if (sync) flushSync(notify);
    else notify();
  }

  private onScroll = () => this.refresh();

  /** The element of a block rendered by a mounted island, with that island's editor. */
  mountedBlock(id: string) {
    for (const slot of this.pool.slots) {
      const island = slot.active ? this.islands.get(slot.id) : undefined;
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

  /** Recompute which rows are wanted near the viewport and bind slots to them. */
  refresh(sync = true) {
    if (this.dead || !this.rows.length) return;
    const y = Math.max(0, this.scrollTop - this.canvasTop());
    const height = getViewportHeight(this.viewport);
    const buffer = this.options.overscan ?? height * 1.5;
    const first = this.heights.find(Math.max(0, y - buffer));
    const last = this.heights.find(y + height + buffer);
    const pinned = new Set<number>();
    const selection = this.selectionEnds();
    for (const slot of this.pool.slots) {
      if (!slot.active || !slot.element) continue;
      // A focused block (a link, a code block's copy button) stays mounted while focused, and so
      // do the blocks holding the ends of a text selection: parking or rebinding them would move
      // the selection boundary and silently shorten what the reader copies.
      if (
        slot.element.contains(document.activeElement) ||
        selection?.nodes.some((node) => slot.element!.contains(node))
      )
        pinned.add(slot.id);
    }
    const indices = Array.from({ length: last - first + 1 }, (_, i) => first + i);
    // The rows between the selection ends, up to the cap, so the selected text stays contiguous.
    const between = selection ? this.selectionRows(selection.nodes) : null;
    if (between && between[1] - between[0] + 1 <= (this.options.selectionPinLimit ?? 200))
      for (let index = between[0]; index <= between[1]; index++)
        if (index < first || index > last) indices.push(index);
    const wanted = new Set(indices);
    const resumed = new Set<number>();
    for (const slot of this.pool.slots)
      if ((wanted.has(slot.index) || pinned.has(slot.id)) && this.preserve.activate(slot.id))
        resumed.add(slot.id);
    for (const slot of this.pool.slots)
      if (slot.active && !wanted.has(slot.index) && !pinned.has(slot.id))
        this.preserve.park(slot.id, this.islands.get(slot.id)?.ids.join(',') ?? '');
    const protectedSlots = new Set([...this.preserve.ids(), ...resumed]);
    const changed = this.pool.update(indices, (i) => this.rows[i].pool, pinned, protectedSlots);
    for (const id of [...this.islands.keys()])
      if (!this.pool.slots.some((slot) => slot.id === id)) this.dropIsland(id);
    if (changed) this.publish(sync);
  }

  /** The DOM nodes at the ends of a non-collapsed selection inside the canvas, or null. */
  private selectionEnds() {
    const selection = document.getSelection?.();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
    const nodes = [selection.anchorNode, selection.focusNode].filter(
      (node): node is Node => !!node && this.canvas.contains(node),
    );
    return nodes.length ? { nodes } : null;
  }

  /** The row indices of the selection ends, ordered, when both are in mounted islands. */
  private selectionRows(nodes: Node[]): [number, number] | null {
    const rows = nodes.flatMap((node) => {
      const slot = this.pool.slots.find((item) => item.active && item.element?.contains(node));
      return slot ? [slot.index] : [];
    });
    if (rows.length < 2) return null;
    return [Math.min(...rows), Math.max(...rows)];
  }

  private onSelectionChange = () => {
    // A selection that ended releases the blocks it pinned on the next refresh.
    if (!this.selectionEnds() && this.pool.slots.some((slot) => slot.active)) this.refresh();
  };

  private dropIsland(id: number) {
    const island = this.islands.get(id);
    this.islands.delete(id);
    this.preserve.forget(id);
    if (!island) return;
    island.release?.();
    try {
      island.kernel.destroy();
    } catch {
      // A plugin cleanup failing must not stop the recycler.
    }
  }

  island(slot: Slot): Island {
    let island = this.islands.get(slot.id);
    if (!island) {
      island = { data: '', generation: -1, ids: [], kernel: this.createIsland() };
      this.islands.set(slot.id, island);
    }
    return island;
  }

  /** Load the slot's row into its island when the row or its content changed. */
  bind(slot: Slot) {
    const island = this.island(slot);
    const editor = island.kernel.getLexicalEditor();
    const row = this.rows[slot.index];
    if (!editor || !row) return;
    // The island's editor exists from its first bind on.
    island.release ??= relayDocumentServices(this, island);
    const rebound = island.generation !== slot.generation;
    const data = JSON.stringify([row.data]);
    if (!rebound && data === island.data) return;
    island.generation = slot.generation;
    island.ids = [row.id];
    island.data = data;
    // Loaded as stored: no transform runs, so the island keeps the document's node ids as they are.
    setEditorStateAsStored(editor, editor.parseEditorState(rootJson([row.data])), {
      tag: VIRTUAL_BIND_TAG,
    });
    // A bind is not an edit: the island's undo stack would otherwise keep every state it showed.
    editor.dispatchCommand(CLEAR_HISTORY_COMMAND, undefined);
    this.queueMeasure();
  }

  /**
   * Heading ids from the document editor's slugs: islands do not compute anchors themselves, since
   * one block cannot deduplicate slugs against the rest of the document.
   */
  private applyAnchors(slot: Slot) {
    const anchorOf = this.anchorOf;
    const editor = this.islands.get(slot.id)?.kernel.getLexicalEditor();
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
  unbind(slot: Slot) {
    const island = this.islands.get(slot.id);
    const editor = island?.kernel.getLexicalEditor();
    island && (island.generation = -1);
    if (!island || !editor || !island.ids.length) return;
    island.ids = [];
    island.data = '';
    setEditorStateAsStored(editor, editor.parseEditorState(rootJson([EMPTY_BLOCK])), {
      tag: VIRTUAL_BIND_TAG,
    });
    // A bind is not an edit: the island's undo stack would otherwise keep every state it showed.
    editor.dispatchCommand(CLEAR_HISTORY_COMMAND, undefined);
  }

  attach(slot: Slot, element: HTMLElement | null) {
    if (slot.element) this.observer.unobserve(slot.element);
    slot.element = element ?? undefined;
    if (element) this.observer.observe(element);
  }

  /** Commit a rendered slot: place its host, bind or empty its island, set its release hook. */
  commitSlot(slot: Slot, host: HTMLElement, mounted: boolean, onRelease?: () => void) {
    mountOrderedSlot(this.preserve, this.pool.slots, slot, this.canvas, host);
    if (mounted) {
      this.bind(slot);
      this.applyAnchors(slot);
    } else this.unbind(slot);
    slot.beforeRelease = onRelease;
  }

  private anchor() {
    const index = findAnchorIndex(
      this.canvas,
      this.viewport,
      this.pool.slots,
      this.heights,
      '[data-virtual-editor-slot]',
    );
    return {
      id: this.previousIds[index] ?? this.rows[index]?.id,
      offset: this.scrollTop - this.canvasTop() - this.blockOffset(index),
    };
  }
  private restore(anchor: ReturnType<EditorRecycler['anchor']>) {
    this.canvas.style.height = `${this.heights.total + this.leadingMargin}px`;
    const index = anchor.id ? (this.indices.get(anchor.id) ?? -1) : -1;
    if (index >= 0)
      setScrollTop(this.viewport, this.canvasTop() + this.blockOffset(index) + anchor.offset);
  }
  private queueMeasure() {
    if (!this.dead && !this.frame) this.frame = requestAnimationFrame(() => this.measure());
  }
  /** translateY of a slot: its row's offset minus the island's own leading margin. */
  slotOffset(slot: Slot) {
    return this.blockOffset(slot.index) - (this.metrics.get(this.rows[slot.index]?.id)?.top ?? 0);
  }
  private get leadingMargin() {
    return this.metrics.get(this.rows[0]?.id)?.top ?? 0;
  }
  blockOffset(index: number) {
    return this.heights.offset(index) + this.leadingMargin;
  }
  /** Measure now (after a React commit) instead of on the next frame. */
  commitLayout() {
    cancelAnimationFrame(this.frame);
    this.measure(false);
  }

  private measure(sync = true) {
    this.frame = 0;
    if (this.dead) return;
    const anchor = this.anchor();
    let changed = false;
    if (Math.abs(this.canvas.clientWidth - this.width) > 0.5) {
      this.width = this.canvas.clientWidth;
      this.metrics.clear();
      this.heights = this.buildHeights();
      changed = true;
    }
    const lastIndex = this.rows.length - 1;
    const measured = new Set<number>();
    for (const slot of this.pool.slots) {
      if (!slot.active) continue;
      const island = this.islands.get(slot.id);
      const editor = island?.kernel.getLexicalEditor();
      const root = editor?.getRootElement();
      if (!editor || !root || !island?.ids.length) continue;
      const elements = editor.getEditorState().read(() =>
        $getRoot()
          .getChildren()
          .map((node) => editor.getElementByKey(node.getKey())),
      );
      const bounds = root.getBoundingClientRect();
      island.ids.forEach((id, i) => {
        const index = this.indices.get(id) ?? -1;
        const element = elements[i];
        if (index < 0 || !element) return;
        element.toggleAttribute('data-document-first', index === 0);
        element.toggleAttribute('data-document-last', index === lastIndex);
        // Sibling rules (the block after a heading starts flush) cannot see across islands.
        element.toggleAttribute(
          'data-after-heading',
          this.rows[index - 1]?.data.type === 'heading',
        );
        element.dataset.virtualBlockId = id;
        const rect = element.getBoundingClientRect();
        const next = elements[i + 1]?.getBoundingClientRect();
        const style = getComputedStyle(element);
        const top = i === 0 ? rect.top - bounds.top : parseFloat(style.marginTop) || 0;
        const bottom =
          i === island.ids.length - 1
            ? bounds.bottom - rect.bottom
            : parseFloat(style.marginBottom) || 0;
        if (Math.abs(top - (this.metrics.get(id)?.top ?? 0)) > 0.1) changed = true;
        this.metrics.set(id, {
          bottom,
          gap: next ? next.top - rect.bottom : undefined,
          height: rect.height,
          top,
        });
        measured.add(index);
        if (index > 0) measured.add(index - 1);
      });
    }
    for (const index of measured) {
      const metrics = this.metrics.get(this.rows[index].id);
      if (!metrics) continue;
      const height = Math.max(
        1,
        occupiedHeight(metrics, this.metrics.get(this.rows[index + 1]?.id)),
      );
      if (Math.abs(height - this.heights.values[index]) > 0.1) {
        this.heights.update(index, height);
        changed = true;
      }
    }
    if (changed) {
      this.restore(anchor);
      this.refresh(false);
      this.publish(sync);
    }
  }

  /** The scroll position that aligns a block with the viewport's start or centre; measured when mounted. */
  scrollTopFor(index: number, block: 'start' | 'center' = 'start') {
    const rect = this.mountedBlock(this.rows[index].id)?.element.getBoundingClientRect();
    const top =
      this.canvasTop() +
      (rect ? rect.top - this.canvas.getBoundingClientRect().top : this.blockOffset(index));
    const height = rect?.height ?? this.heights.values[index];
    return Math.max(
      0,
      block === 'center' ? top - (getViewportHeight(this.viewport) - height) / 2 : top,
    );
  }

  scrollTo(index: number, block: 'start' | 'center' = 'start', behavior?: ScrollBehavior) {
    const top = this.scrollTopFor(Math.max(0, Math.min(index, this.rows.length - 1)), block);
    // A smooth scroll mounts blocks through the scroll listener as it moves.
    if (behavior === 'smooth') return this.viewport.scrollTo({ behavior, top });
    setScrollTop(this.viewport, top);
    this.refresh();
  }

  dispose() {
    this.dead = true;
    this.document.dispose();
    this.observer.disconnect();
    cancelAnimationFrame(this.frame);
    this.viewport.removeEventListener('scroll', this.onScroll);
    window.removeEventListener('resize', this.onScroll);
    document.removeEventListener('selectionchange', this.onSelectionChange);
    this.listeners.clear();
    for (const id of [...this.islands.keys()]) this.dropIsland(id);
    this.preserve.clear();
  }
}
