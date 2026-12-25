import type { FindMatch } from './search';

/** The DOM range covering text offsets [start, end) of `element`'s text content. */
function rangeAt(element: HTMLElement, start: number, end: number): Range {
  const range = document.createRange();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let offset = 0;
  let startSet = false;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const next = offset + node.length;
    if (!startSet && start < next) {
      range.setStart(node, start - offset);
      startSet = true;
    }
    if (startSet && end <= next) {
      range.setEnd(node, end - offset);
      return range;
    }
    offset = next;
  }
  range.selectNodeContents(element);
  return range;
}

/**
 * DOM ranges in a mounted block for its matches, in order (null where the rendered text has no
 * match to show). The rendered text is searched again: when it holds as many matches as the
 * document, they pair up in order; otherwise each match takes the rendered one nearest its offset,
 * for blocks whose rendering adds or drops text (formulas, diagrams).
 */
export function matchRanges(
  element: HTMLElement,
  matches: readonly FindMatch[],
  pattern: RegExp,
): (Range | null)[] {
  const shown = [...(element.textContent ?? '').matchAll(pattern)].map((found) => ({
    start: found.index,
    end: found.index + found[0].length,
  }));
  if (!shown.length) return matches.map(() => null);
  const paired =
    shown.length === matches.length
      ? shown
      : matches.map((match) =>
          shown.reduce((best, at) =>
            Math.abs(at.start - match.domStart) < Math.abs(best.start - match.domStart) ? at : best,
          ),
        );
  return paired.map((at) => rangeAt(element, at.start, at.end));
}

/** The part of the screen a scroll container shows, in client coordinates. */
export interface ScrollViewport {
  readonly bottom: number;
  /** Scrolls the content by `by` px, instantly. */
  readonly scrollBy: (by: number) => void;
  readonly top: number;
}

/** The nearest ancestor of `element` that scrolls its overflowing content, or null for the page. */
export function scrollContainerOf(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement)
    if (
      /auto|scroll/.test(getComputedStyle(node).overflowY) &&
      node.scrollHeight > node.clientHeight
    )
      return node;
  return null;
}

/** The nearest ancestor of `element` that scrolls its overflowing content, else the page. */
export function scrollViewport(element: HTMLElement): ScrollViewport {
  const node = scrollContainerOf(element);
  if (node) {
    const top = node.getBoundingClientRect().top + node.clientTop;
    return {
      top,
      bottom: top + node.clientHeight,
      scrollBy: (by) => node.scrollBy({ top: by, behavior: 'instant' }),
    };
  }
  return {
    top: 0,
    bottom: window.innerHeight,
    scrollBy: (by) => window.scrollBy({ top: by, behavior: 'instant' }),
  };
}
