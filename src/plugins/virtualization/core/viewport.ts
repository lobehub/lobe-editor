import type { EditorVirtualizationOptions } from '../types';
import type { HeightIndex, Slot } from './layout';
import type { PreserveNodeManager } from './preserve';
import type { EditorRecycler } from './recycler';

export function resolveScrollContainer(
  canvas: HTMLElement,
  configured: EditorVirtualizationOptions['scrollContainer'],
): HTMLElement | Window {
  const element =
    typeof configured === 'function'
      ? configured()
      : configured && 'current' in configured
        ? configured.current
        : configured;
  if (configured) {
    if (!element) throw new Error('Virtual scrollContainer is not mounted');
    if (!element.contains(canvas))
      throw new Error('Virtual scrollContainer must contain the content');
    return element;
  }
  for (let parent = canvas.parentElement; parent; parent = parent.parentElement)
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
  return window;
}

export function getScrollTop(viewport: HTMLElement | Window): number {
  return viewport instanceof HTMLElement ? viewport.scrollTop : window.scrollY;
}

export function setScrollTop(viewport: HTMLElement | Window, top: number): void {
  if (viewport instanceof HTMLElement) viewport.scrollTop = top;
  else window.scrollTo(window.scrollX, top);
}

export function getViewportTop(viewport: HTMLElement | Window): number {
  return viewport instanceof HTMLElement
    ? viewport.getBoundingClientRect().top + viewport.clientTop
    : 0;
}

export function getViewportHeight(viewport: HTMLElement | Window): number {
  return viewport instanceof HTMLElement ? viewport.clientHeight : window.innerHeight;
}

export function getCanvasTop(canvas: HTMLElement, viewport: HTMLElement | Window): number {
  return canvas.getBoundingClientRect().top - getViewportTop(viewport) + getScrollTop(viewport);
}

export function mountOrderedSlot(
  preserve: PreserveNodeManager,
  slots: Slot[],
  slot: Slot,
  canvas: HTMLElement,
  host: HTMLElement,
): void {
  const next = slots
    .filter((other) => other.active && other.index > slot.index)
    .sort((a, b) => a.index - b.index)
    .map((other) => preserve.host(other.id))
    .find((element) => element?.parentElement === canvas);
  preserve.mount(slot.id, host, slot.active ? canvas : null, next ?? null);
}

export function findAnchorIndex(
  canvas: HTMLElement,
  viewport: HTMLElement | Window,
  slots: Slot[],
  heights: HeightIndex,
  slotSelector: string,
): number {
  const bounds = canvas.getBoundingClientRect();
  // jsdom and some embedded webviews have no elementFromPoint: fall back to the height index.
  const target = globalThis.document
    .elementFromPoint?.(
      bounds.left + bounds.width / 2,
      Math.max(getViewportTop(viewport) + 8, bounds.top + 1),
    )
    ?.closest(slotSelector);
  const slot = slots.find((item) => item.active && item.element === target);
  return (
    slot?.index ??
    heights.find(Math.max(0, getScrollTop(viewport) - getCanvasTop(canvas, viewport)))
  );
}

/** The DOM nodes at the ends of a non-collapsed selection inside the canvas, or null. */
export function selectionEnds(canvas: HTMLElement) {
  const selection = document.getSelection?.();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const nodes = [selection.anchorNode, selection.focusNode].filter(
    (node): node is Node => !!node && canvas.contains(node),
  );
  return nodes.length ? { nodes } : null;
}

/** The row indices of the selection ends, ordered, when both are in mounted islands. */
export function selectionRows(slots: Slot[], nodes: Node[]): [number, number] | null {
  const rows = nodes.flatMap((node) => {
    const slot = slots.find((item) => item.active && item.element?.contains(node));
    return slot ? [slot.index] : [];
  });
  if (rows.length < 2) return null;
  return [Math.min(...rows), Math.max(...rows)];
}

/**
 * The element has a layout box. Without one (a `display: none` ancestor) every row measures zero:
 * taken as real heights they mount more rows to fill the viewport, which measure zero too, and
 * layout never settles.
 */
export function hasLayoutBox(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

/** The scroll position that aligns row `index` with the viewport's start or centre; measured when mounted. */
export function scrollTopForRow(host: EditorRecycler, index: number, block: 'start' | 'center') {
  const rect = host.mountedBlock(host.rows[index].id)?.element.getBoundingClientRect();
  const top =
    getCanvasTop(host.canvas, host.viewport) +
    (rect ? rect.top - host.canvas.getBoundingClientRect().top : host.blockOffset(index));
  const height = rect?.height ?? host.heights.values[index];
  return Math.max(
    0,
    block === 'center' ? top - (getViewportHeight(host.viewport) - height) / 2 : top,
  );
}
