import type { LexicalEditor } from 'lexical';

import { type BlockLocator, getBlockLocator, watchBlockLocator } from '../locator/registry';
import { matchRanges, scrollViewport } from './dom';
import { FindIndex, type FindMatch, MatchCache, queryPattern } from './search';

export interface DocumentFindOptions {
  /** CSS Custom Highlight names for all matches and the current one. Default 'lobe-editor-find' / 'lobe-editor-find-current'. */
  highlights?: { all: string; current: string };
  /** Room kept clear at the top/bottom of the scroll viewport (sticky headers, bottom bars) when deciding a match is in view and when centering it. Default { top: 0, bottom: 0 }. */
  inset?: { top: number; bottom: number };
  /** Debounce before a typed query is searched, ms. Default 150. */
  settleMs?: number;
}

export interface DocumentFindSnapshot {
  /** Index of the current match, -1 when none. */
  current: number;
  /** The query as typed. */
  query: string;
  /** Matches for the settled query. */
  total: number;
}

export interface DocumentFind {
  /** Stops watching, cancels pending moves, removes both highlights. */
  dispose: () => void;
  getSnapshot: () => DocumentFindSnapshot;
  /** Next/previous match (wrapping): reveals its block through the locator if it is not mounted, then centers the match itself (its range box, not its element) unless already in view; moves run one at a time and only the latest request is shown. */
  move: (by: 1 | -1) => void;
  /** Sets the query; matches update after settleMs; a new query starts at the first match at or below the top of the viewport and reveals it. */
  setQuery: (query: string) => void;
  subscribe: (listener: () => void) => () => void;
}

const HIGHLIGHTS = { all: 'lobe-editor-find', current: 'lobe-editor-find-current' };
const NO_INSET = { top: 0, bottom: 0 };

const canHighlight = () => typeof CSS !== 'undefined' && 'highlights' in CSS;

/** Calls `visit` for each run of matches in one block, in order; stops when it returns true. */
function eachBlock(
  matches: readonly FindMatch[],
  visit: (blockId: string, from: number, to: number) => boolean | void,
) {
  for (let from = 0; from < matches.length;) {
    const blockId = matches[from]!.blockId;
    let to = from + 1;
    while (to < matches.length && matches[to]!.blockId === blockId) to++;
    if (visit(blockId, from, to)) return;
    from = to;
  }
}

/**
 * Find over the document editor's whole state (every top-level block, list items, table cells,
 * inline formatting; a match never spans two lines/cells), kept current incrementally from update
 * payloads; highlights painted in mounted blocks and repainted on locator.subscribe.
 *
 * Works on both surfaces: blocks a virtualized surface has not mounted are counted from the
 * document state and revealed through the block locator when a move reaches them.
 */
export function createDocumentFind(
  editor: LexicalEditor,
  options: DocumentFindOptions = {},
): DocumentFind {
  const names = options.highlights ?? HIGHLIGHTS;
  const settleMs = options.settleMs ?? 150;
  const inset = options.inset ?? NO_INSET;

  const index = new FindIndex(editor);
  const cache = new MatchCache();
  const listeners = new Set<() => void>();
  let query = '';
  let settled = '';
  let pattern = queryPattern('');
  let matches: FindMatch[] = [];
  let current = -1;
  let snapshot: DocumentFindSnapshot = { query, total: 0, current };
  let settleTimer = 0;
  let frame = 0;
  let disposed = false;
  // The latest move asked for, and the one running: reveals run one at a time, since a reveal
  // still settling scrolls back to its own block.
  let latest = 0;
  let running = Promise.resolve();

  const publish = () => {
    if (
      snapshot.query === query &&
      snapshot.total === matches.length &&
      snapshot.current === current
    )
      return;
    snapshot = { query, total: matches.length, current };
    for (const listener of listeners) listener();
  };

  /** Brings the matches up to the document; an edit keeps the current match where it still is. */
  const sync = () => {
    if (!index.refresh()) return;
    const previous = matches[current];
    matches = cache.find(index.blocks, settled);
    current = matches.length ? Math.min(Math.max(current, 0), matches.length - 1) : -1;
    if (previous) {
      let nearest = Infinity;
      for (const [at, match] of matches.entries()) {
        const distance = Math.abs(match.start - previous.start);
        if (match.blockId === previous.blockId && distance < nearest) {
          nearest = distance;
          current = at;
        }
      }
    }
    publish();
  };

  const rangeOf = (locator: BlockLocator, at: number): Range | null => {
    const { blockId } = matches[at]!;
    const element = locator.element(blockId);
    if (!element) return null;
    let from = at;
    let to = at + 1;
    while (from > 0 && matches[from - 1]!.blockId === blockId) from--;
    while (to < matches.length && matches[to]!.blockId === blockId) to++;
    return matchRanges(element, matches.slice(from, to), pattern)[at - from] ?? null;
  };

  const paint = () => {
    if (!canHighlight()) return;
    const locator = getBlockLocator(editor);
    const all: Range[] = [];
    let active: Range | null = null;
    if (locator)
      eachBlock(matches, (blockId, from, to) => {
        const element = locator.element(blockId);
        if (!element) return;
        const ranges = matchRanges(element, matches.slice(from, to), pattern);
        for (const range of ranges) if (range) all.push(range);
        if (current >= from && current < to) active = ranges[current - from] ?? null;
      });
    CSS.highlights.set(names.all, new Highlight(...all));
    const marked = active ? new Highlight(active) : new Highlight();
    marked.priority = 1;
    CSS.highlights.set(names.current, marked);
  };

  const schedule = () => {
    if (frame || disposed) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      sync();
      paint();
    });
  };

  /** The first match at or below the top of the viewport, else the first one. */
  const firstInView = () => {
    const locator = getBlockLocator(editor);
    if (!locator) return 0;
    // The viewport's top line, on screen and in locator offsets (by the first mounted block).
    const anchor = index.blocks.find((block) => locator.element(block.id));
    const anchorElement = anchor && locator.element(anchor.id);
    if (!anchorElement) return 0;
    // The viewport's own top: the inset only keeps a shown match clear of headers, and a reader at
    // the top of the document must start at its first match.
    const line = scrollViewport(anchorElement).top;
    const viewTop =
      (locator.offset(anchor.id) ?? 0) - (anchorElement.getBoundingClientRect().top - line);
    let first = 0;
    eachBlock(matches, (blockId, from, to) => {
      const element = locator.element(blockId);
      if (!element) {
        if ((locator.offset(blockId) ?? -Infinity) < viewTop) return false;
        first = from;
        return true;
      }
      const ranges = matchRanges(element, matches.slice(from, to), pattern);
      for (let at = from; at < to; at++)
        if ((ranges[at - from] ?? element).getBoundingClientRect().bottom >= line) {
          first = at;
          return true;
        }
      return false;
    });
    return first;
  };

  /** Shows the current match once the moves before it have run, unless another is asked for first. */
  const show = () => {
    const token = ++latest;
    const run = async () => {
      const locator = getBlockLocator(editor);
      if (token !== latest || !locator || !matches[current]) return;
      let range = rangeOf(locator, current);
      if (!range) {
        await locator.reveal(matches[current]!.blockId, { block: 'center' });
        if (token !== latest || !matches[current]) return;
        range = rangeOf(locator, current);
      }
      const element = locator.element(matches[current]!.blockId);
      if (range && element) {
        // Its own box, not its block's: a block taller than the viewport holds several matches.
        const viewport = scrollViewport(element);
        const box = range.getBoundingClientRect();
        const top = viewport.top + inset.top;
        const bottom = viewport.bottom - inset.bottom;
        if (box.top < top || box.bottom > bottom)
          viewport.scrollBy(box.top + box.height / 2 - (top + bottom) / 2);
      }
      paint();
    };
    // A failed reveal does not stop the moves queued behind it.
    running = running.then(run, run);
  };

  const settle = () => {
    settleTimer = 0;
    if (query === settled) return;
    settled = query;
    pattern = queryPattern(settled);
    index.refresh();
    matches = cache.find(index.blocks, settled);
    current = matches.length ? firstInView() : -1;
    publish();
    paint();
    if (current >= 0) show();
    else latest++;
  };

  let stopLocator = () => {};
  const followLocator = () => {
    stopLocator();
    stopLocator = getBlockLocator(editor)?.subscribe(schedule) ?? (() => {});
    schedule();
  };
  followLocator();
  const stopSurface = watchBlockLocator(editor, followLocator);
  const stopIndex = index.watch(schedule);

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setQuery(next) {
      if (disposed) return;
      query = next;
      publish();
      clearTimeout(settleTimer);
      settleTimer = window.setTimeout(settle, settleMs);
    },
    move(by) {
      if (disposed) return;
      sync();
      const total = matches.length;
      if (!total) return;
      current = current < 0 ? (by > 0 ? 0 : total - 1) : (current + by + total) % total;
      publish();
      paint();
      show();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      latest++;
      clearTimeout(settleTimer);
      cancelAnimationFrame(frame);
      stopIndex();
      stopSurface();
      stopLocator();
      listeners.clear();
      if (canHighlight()) {
        CSS.highlights.delete(names.all);
        CSS.highlights.delete(names.current);
      }
    },
  };
}
