import type { SerializedBlock } from '../utils/serialize';

export interface BlockMetrics {
  bottom: number;
  /** Measured distance to the next block when both render in one island. */
  gap?: number;
  height: number;
  top: number;
}

/** CSS margin collapsing for two adjoining vertical margins. */
export function collapsedMargin(a: number, b: number) {
  return Math.max(0, a, b) + Math.min(0, a, b);
}

/** The space a block takes in the document flow: its box plus the gap to the next block. */
export function occupiedHeight(current: BlockMetrics, next?: Pick<BlockMetrics, 'top'>) {
  return current.height + (current.gap ?? collapsedMargin(current.bottom, next?.top ?? 0));
}

/** Row heights as a Fenwick tree: prefix offsets and offset → row lookups in O(log n). */
export class HeightIndex {
  private readonly tree: Float64Array;
  readonly values: number[];

  constructor(values: number[]) {
    this.values = [...values];
    this.tree = new Float64Array(values.length + 1);
    for (let i = 1; i <= values.length; i++) {
      this.tree[i] += values[i - 1];
      const parent = i + (i & -i);
      if (parent < this.tree.length) this.tree[parent] += this.tree[i];
    }
  }

  /** Sum of the heights of rows [0, index). */
  offset(index: number) {
    let sum = 0;
    for (let i = index; i > 0; i -= i & -i) sum += this.tree[i];
    return sum;
  }

  get total() {
    return this.offset(this.values.length);
  }

  update(index: number, height: number) {
    const delta = height - this.values[index];
    this.values[index] = height;
    for (let i = index + 1; i < this.tree.length; i += i & -i) this.tree[i] += delta;
  }

  /** The row that covers `offset`, clamped to the last row. */
  find(offset: number) {
    let index = 0;
    let bit = 1;
    while (bit * 2 < this.tree.length) bit *= 2;
    for (; bit; bit >>= 1) {
      const next = index + bit;
      if (next < this.tree.length && this.tree[next] <= offset) {
        index = next;
        offset -= this.tree[next];
      }
    }
    return Math.min(index, Math.max(0, this.values.length - 1));
  }
}

export interface Slot {
  active: boolean;
  beforeRelease?: () => void;
  element?: HTMLElement;
  /** Bumped whenever the slot is bound to another row. */
  generation: number;
  id: number;
  index: number;
  pool: string;
}

/** Island slots reused by block type, so a recycled island keeps compatible plugins and DOM. */
export class TypePool {
  slots: Slot[] = [];
  created = 0;
  reused = 0;
  disposed = 0;

  update(
    indices: number[],
    typeOf: (index: number) => string,
    pinned = new Set<number>(),
    preserved = new Set<number>(),
  ) {
    const wanted = new Set(indices);
    let changed = false;
    for (const slot of this.slots) {
      if (slot.active && !wanted.has(slot.index) && !pinned.has(slot.id)) {
        slot.beforeRelease?.();
        slot.active = false;
        changed = true;
      }
    }
    const bound = new Set(this.slots.filter((slot) => slot.active).map((slot) => slot.index));
    const idle = new Map<string, Slot[]>();
    const owned = new Map(
      this.slots
        .filter((slot) => !slot.active && preserved.has(slot.id))
        .map((slot) => [slot.index, slot]),
    );
    for (const slot of this.slots) {
      if (!slot.active && !preserved.has(slot.id)) {
        const bucket = idle.get(slot.pool) ?? [];
        bucket.push(slot);
        idle.set(slot.pool, bucket);
      }
    }
    for (const index of indices) {
      if (bound.has(index)) continue;
      const pool = typeOf(index);
      let slot = owned.get(index) ?? idle.get(pool)?.pop();
      if (!slot) {
        slot = { active: false, generation: 0, id: ++this.created, index: -1, pool };
        this.slots.push(slot);
      }
      if (slot.index !== index) {
        if (slot.index >= 0) this.reused++;
        slot.index = index;
        slot.generation++;
      }
      slot.active = true;
      changed = true;
    }
    const parked = this.slots.filter((slot) => !slot.active && preserved.has(slot.id)).length;
    let excess = this.slots.length - Math.max(16, indices.length * 2 + pinned.size) - parked;
    if (excess > 0) {
      this.slots = this.slots.filter((slot) => {
        if (!slot.active && !preserved.has(slot.id) && excess-- > 0) {
          this.disposed++;
          return false;
        }
        return true;
      });
      changed = true;
    }
    return changed;
  }
}

const weights = new WeakMap<SerializedBlock, number>();
/** Text length in Latin-character units: a CJK character is about two. */
function textUnits(node: SerializedBlock): number {
  const cached = weights.get(node);
  if (cached !== undefined) return cached;
  const value =
    typeof node.text === 'string'
      ? node.text.replaceAll(/[\u0080-\uFFFF]/g, 'xx').length
      : (node.children ?? []).reduce((sum, child) => sum + textUnits(child), 0);
  weights.set(node, value);
  return value;
}

const LINE = 26;
const CHAR = 8;
const HEADING_LINE: Record<string, number> = { h1: 38, h2: 32, h3: 28, h4: 25, h5: 20, h6: 20 };

const lines = (node: SerializedBlock, width: number, charWidth = CHAR) =>
  Math.max(1, Math.ceil((textUnits(node) * charWidth) / Math.max(80, width)));

/**
 * A first guess at a block's rendered height (px) before it is measured, from its JSON alone. It
 * only has to be close: mounted blocks are measured and the guess is replaced.
 */
export function estimateHeight(node: SerializedBlock, width: number): number {
  const children = (inner = width) =>
    (node.children ?? []).reduce((sum, child) => sum + estimateHeight(child, inner), 0);
  switch (node.type) {
    case 'paragraph':
    case 'listitem': {
      const nested = (node.children ?? []).filter((child) => child.type === 'list');
      const own = { ...node, children: (node.children ?? []).filter((c) => c.type !== 'list') };
      const text = textUnits(own) > 0 || nested.length === 0 ? lines(own, width) * LINE : 0;
      return (
        text +
        (node.type === 'paragraph' ? 16 : 4) +
        nested.reduce((sum, list) => sum + estimateHeight(list, width - 24), 0)
      );
    }
    case 'heading': {
      const line = HEADING_LINE[node.tag as string] ?? 28;
      return lines(node, width, (CHAR * line) / LINE) * line + 32;
    }
    case 'quote': {
      return lines(node, width - 36) * LINE + 16;
    }
    case 'list': {
      return children(width - 24) + 16;
    }
    case 'code': {
      const code = typeof node.code === 'string' ? node.code : '';
      return Math.min(600, code.split('\n').length * 22) + 56;
    }
    case 'image':
    case 'block-image':
    case 'video': {
      return node.width && node.height
        ? (Math.min(width, node.width) * node.height) / node.width + 24
        : 240;
    }
    case 'horizontalrule': {
      return 40;
    }
    case 'math':
    case 'mathBlock': {
      return 80;
    }
    case 'chart':
    case 'link-iframe': {
      return 360;
    }
    case 'table': {
      return (
        (node.children ?? []).reduce(
          (sum, row) =>
            sum +
            Math.max(
              40,
              ...(row.children ?? []).map((cell) =>
                estimateHeight(cell, width / Math.max(1, row.children?.length ?? 1)),
              ),
            ),
          0,
        ) + 32
      );
    }
    case 'tablecell': {
      return children() + 8;
    }
    default: {
      return Math.max(24, children() + 16);
    }
  }
}
