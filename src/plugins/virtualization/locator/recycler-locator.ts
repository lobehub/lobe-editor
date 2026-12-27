import { focusAtPoint } from '../core/blank-press';
import type { EditorRecycler } from '../core/recycler';
import { createPointApi } from './points';
import type { BlockLocator } from './registry';

/** Frames reveal waits for a smooth scroll and the remeasurement it causes before settling. */
const REVEAL_FRAMES = 120;

export interface RecyclerBlockLocator extends BlockLocator {
  /** The surface committed a render; listeners hear about it when the recycler published since. */
  committed: () => void;
  dispose: () => void;
}

/** Block addressing over a recycler: rows that are not mounted are located by estimated height. */
export function createRecyclerBlockLocator(
  controller: EditorRecycler,
  content: HTMLElement,
): RecyclerBlockLocator {
  const listeners = new Set<() => void>();
  let notified = -1;
  let disposed = false;
  const element = (blockId: string) => controller.mountedBlock(blockId)?.element ?? null;
  const offset = (blockId: string) => {
    const index = controller.indexOf(blockId);
    if (index === undefined) return null;
    const top = content.getBoundingClientRect().top;
    const mounted = element(blockId);
    if (mounted) return mounted.getBoundingClientRect().top - top;
    return controller.canvas.getBoundingClientRect().top - top + controller.blockOffset(index);
  };
  const points = createPointApi(
    controller.master,
    (blockId) => controller.rows[controller.indexOf(blockId) ?? -1]?.key ?? null,
    (blockId) => {
      for (const slot of controller.pool.slots) {
        const island = slot.active ? controller.islands.get(slot.id) : undefined;
        const position = island?.ids.indexOf(blockId) ?? -1;
        const editor = island?.kernel.getLexicalEditor();
        if (editor && position >= 0) return { editor, position };
      }
      return null;
    },
  );
  return {
    ...points,
    container: content,
    virtual: true,
    get documentSelected() {
      return controller.editing.all.active;
    },
    element,
    editorOf: (blockId) => controller.mountedBlock(blockId)?.editor ?? null,
    focusAt: (clientX, clientY) =>
      !!controller.options.editable && focusAtPoint(controller, clientX, clientY),
    clientTop(blockId) {
      const at = offset(blockId);
      return at === null ? null : content.getBoundingClientRect().top + at;
    },
    offset,
    async reveal(blockId, options) {
      const start = controller.indexOf(blockId);
      if (start === undefined) return null;
      const block = options?.block ?? 'start';
      controller.scrollTo(start, block, options?.behavior);
      // Mounting measures the block, which can move it; settle once the scroll position holds still.
      let previous = Number.NaN;
      let corrected: { top: number; target: number } | undefined;
      for (let frame = 0; frame < REVEAL_FRAMES; frame++) {
        // Not Promise.withResolvers: Safari before 17.4 lacks it and consumers do not polyfill it.
        await new Promise<number>((resolve) => requestAnimationFrame(resolve));
        const index = controller.indexOf(blockId);
        if (disposed || index === undefined) return null;
        const top = controller.scrollTop;
        const mounted = element(blockId);
        if (!mounted && top === previous && !controller.measuring) {
          // Measuring the blocks around the landing moved this one out of reach: aim again from
          // the corrected heights. Each landing measures more of the way, so this converges.
          const target = controller.scrollTopFor(index, block);
          if (Math.abs(target - top) > 1) controller.scrollTo(index, block);
        } else if (mounted && top === previous && !controller.measuring) {
          const target = controller.scrollTopFor(index, block);
          // An unchanged target that the last correction could not reach lies past the scroll range.
          if (
            Math.abs(target - top) <= 1 ||
            (corrected?.top === top && Math.abs(corrected.target - target) <= 1)
          )
            return mounted;
          controller.scrollTo(index, block);
          corrected = { top: controller.scrollTop, target };
        }
        previous = top;
      }
      return disposed ? null : element(blockId);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    committed() {
      if (controller.revision === notified) return;
      notified = controller.revision;
      listeners.forEach((listener) => listener());
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
