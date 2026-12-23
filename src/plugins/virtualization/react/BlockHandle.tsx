import { memo, type PointerEvent as ReactPointerEvent, useState } from 'react';
import { createPortal } from 'react-dom';

import type { Slot } from '../core/layout';
import type { EditorRecycler } from '../core/recycler';
import { styles } from './style';

/** The drop position for a pointer at `clientY`: before the row under it, or after its middle. */
function dropIndex(controller: EditorRecycler, clientY: number) {
  const index = controller.rowAt(clientY);
  const top = controller.canvas.getBoundingClientRect().top + controller.blockOffset(index);
  return clientY > top + controller.heights.values[index] / 2 ? index + 1 : index;
}

/**
 * The drag handle of one row on an editable virtualized surface. Dragging moves the row in the
 * document editor (keys and ids kept, so a collaboration binding records a move); the drop line
 * is placed from the height index, so a target that is not mounted can still be reached by
 * scrolling while dragging.
 */
export const BlockHandle = memo<{ controller: EditorRecycler; slot: Slot }>(
  ({ controller, slot }) => {
    const [drop, setDrop] = useState<number | null>(null);
    const onPointerDown = (event: ReactPointerEvent) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const id = controller.rows[slot.index]?.id;
      if (!id) return;
      const move = (next: PointerEvent) => setDrop(dropIndex(controller, next.clientY));
      const end = (next: PointerEvent) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', cancel);
        setDrop(null);
        controller.moveBlocks([id], dropIndex(controller, next.clientY));
      };
      const cancel = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', cancel);
        setDrop(null);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', cancel);
      setDrop(dropIndex(controller, event.clientY));
    };
    return (
      <>
        <div
          aria-label="Drag to move block"
          className={styles.handle}
          contentEditable={false}
          data-virtual-block-handle=""
          onPointerDown={onPointerDown}
          role="button"
          tabIndex={-1}
        />
        {drop !== null &&
          createPortal(
            <div
              className={styles.dropLine}
              data-virtual-drop-line=""
              style={{ transform: `translateY(${controller.blockOffset(drop)}px)` }}
            />,
            controller.canvas,
          )}
      </>
    );
  },
);
BlockHandle.displayName = 'BlockHandle';
