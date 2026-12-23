import {
  $getRoot,
  $isDecoratorNode,
  $isElementNode,
  $isLineBreakNode,
  $isTextNode,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
} from 'lexical';

import { $blockIdOf } from '../core/document';

/** One top-level block's searchable text, read from the document editor state. */
export interface FindBlock {
  /**
   * Offsets in `text` of the separators put between lines (list items, table cells, line breaks);
   * the rendered block has no text there, so a DOM offset is a text offset minus the gaps before it.
   */
  readonly gaps: readonly number[];
  /** The block locator's id: its `$.properties.nodeId`, else its node key. */
  readonly id: string;
  readonly key: NodeKey;
  readonly text: string;
}

export interface FindMatch {
  readonly blockId: string;
  /** Where the match starts in the block's rendered text, by the document state. */
  readonly domStart: number;
  readonly end: number;
  readonly start: number;
}

const GAP = '\n';

function $blockText(root: LexicalNode): { text: string; gaps: number[] } {
  let text = '';
  const gaps: number[] = [];
  const gap = () => {
    if (!text || text.endsWith(GAP)) return;
    gaps.push(text.length);
    text += GAP;
  };
  const walk = (node: LexicalNode) => {
    if ($isTextNode(node) || $isDecoratorNode(node)) text += node.getTextContent();
    else if ($isLineBreakNode(node)) gap();
    else if ($isElementNode(node))
      for (const child of node.getChildren()) {
        const line = !child.isInline();
        if (line) gap();
        walk(child);
        if (line) gap();
      }
  };
  walk(root);
  if (text.endsWith(GAP)) {
    gaps.pop();
    text = text.slice(0, -1);
  }
  return { text, gaps };
}

/**
 * The document's top-level blocks as searchable text. Kept current from update payloads: only the
 * blocks an update dirtied are read again, on the next `refresh()`.
 */
export class FindIndex {
  blocks: readonly FindBlock[] = [];
  private byKey = new Map<NodeKey, FindBlock>();
  /** Keys dirtied since the last read; 'all' after a whole new state; null when current. */
  private dirty: Set<NodeKey> | 'all' | null = 'all';

  constructor(private readonly editor: LexicalEditor) {
    this.refresh();
  }

  /** Notes what each update that changed the document dirtied, then calls `onChange`. */
  watch(onChange: () => void): () => void {
    return this.editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
      if (!dirtyElements.size && !dirtyLeaves.size) return;
      // Only the root dirty is a whole new state (setEditorState): every block is read again.
      if (dirtyLeaves.size === 0 && dirtyElements.size === 1 && dirtyElements.has('root'))
        this.dirty = 'all';
      else if (this.dirty !== 'all') {
        const dirty = this.dirty ?? new Set<NodeKey>();
        for (const key of dirtyElements.keys()) dirty.add(key);
        for (const key of dirtyLeaves) dirty.add(key);
        this.dirty = dirty;
      }
      onChange();
    });
  }

  /** Reads the blocks changed since the last read; false when nothing had changed. */
  refresh(): boolean {
    const dirty = this.dirty;
    if (dirty === null) return false;
    this.dirty = null;
    const byKey = new Map<NodeKey, FindBlock>();
    this.blocks = this.editor.getEditorState().read(() =>
      $getRoot()
        .getChildren()
        .map((node) => {
          const key = node.getKey();
          // Same id rule as the block locators: a block without an id is addressed by key.
          const id = $blockIdOf(node);
          const kept = dirty === 'all' || dirty.has(key) ? undefined : this.byKey.get(key);
          const block = kept?.id === id ? kept : { id, key, ...$blockText(node) };
          byKey.set(key, block);
          return block;
        }),
    );
    this.byKey = byKey;
    return true;
  }
}

/** The case-insensitive pattern for a literal query. */
export function queryPattern(query: string): RegExp {
  return new RegExp(query.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
}

/** Finds matches in document order; a block's matches are reused until its text or the query changes. */
export class MatchCache {
  private cached = new WeakMap<FindBlock, { query: string; matches: FindMatch[] }>();

  find(blocks: readonly FindBlock[], query: string): FindMatch[] {
    if (!query) return [];
    const pattern = queryPattern(query);
    return blocks.flatMap((block) => {
      const hit = this.cached.get(block);
      if (hit?.query === query) return hit.matches;
      const matches: FindMatch[] = [];
      let gapIndex = 0;
      for (const found of block.text.matchAll(pattern)) {
        const start = found.index;
        while (gapIndex < block.gaps.length && block.gaps[gapIndex]! < start) gapIndex++;
        matches.push({
          blockId: block.id,
          start,
          end: start + found[0].length,
          domStart: start - gapIndex,
        });
      }
      this.cached.set(block, { query, matches });
      return matches;
    });
  }
}
