import { vi } from 'vitest';

/**
 * jsdom has no layout. Blocks stack inside their editable root at `blockHeight` unless `heights`
 * overrides one by its text; recycler slots sit at their translateY; the viewport scrolls.
 */
export function installLayout({
  blockHeight,
  viewportHeight,
}: {
  blockHeight: number;
  viewportHeight: number;
}) {
  const heights = new Map<string, number>();
  const viewport = document.createElement('div');
  viewport.style.overflowY = 'auto';
  Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: viewportHeight });
  Object.defineProperty(viewport, 'scrollHeight', {
    configurable: true,
    value: 1000 * viewportHeight,
  });
  document.body.append(viewport);

  const isEditable = (element: Element | null) => !!element?.hasAttribute('contenteditable');
  const heightOf = (element: Element): number => {
    if (isEditable(element.parentElement))
      return heights.get(element.textContent ?? '') ?? blockHeight;
    if (isEditable(element)) return [...element.children].reduce((sum, c) => sum + heightOf(c), 0);
    return 0;
  };
  const topOf = (element: Element): number => {
    const parent = element.parentElement;
    if (element === viewport || !parent) return 0;
    let top = topOf(parent) - (parent === viewport ? viewport.scrollTop : 0);
    const shift = /translateY\((-?[\d.]+)px\)/.exec((element as HTMLElement).style.transform);
    if (shift) top += Number(shift[1]);
    if (isEditable(parent))
      for (
        let sibling = element.previousElementSibling;
        sibling;
        sibling = sibling.previousElementSibling
      )
        top += heightOf(sibling);
    return top;
  };
  const rect = (top: number, height: number, width = 800) =>
    ({
      bottom: top + height,
      height,
      left: 0,
      right: width,
      toJSON: () => ({}),
      top,
      width,
      x: 0,
      y: top,
    }) as DOMRect;
  /** The top-level block holding a DOM node. */
  const topLevelBlock = (node: Node): HTMLElement | null => {
    for (let element = node.parentElement; element; element = element.parentElement)
      if (isEditable(element.parentElement)) return element;
    return null;
  };

  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    return rect(topOf(this), this === viewport ? viewportHeight : heightOf(this));
  });
  return { heights, rect, topLevelBlock, topOf, viewport };
}

/** Records ResizeObserver callbacks so a test can report a resize to every observer. */
export function installResizeObservers() {
  const observers = new Set<ResizeObserverCallback>();
  class FakeResizeObserver {
    constructor(private readonly callback: ResizeObserverCallback) {
      observers.add(callback);
    }
    observe() {}
    unobserve() {}
    disconnect() {
      observers.delete(this.callback);
    }
  }
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  return {
    resizeAll: () => observers.forEach((callback) => callback([], {} as ResizeObserver)),
  };
}
