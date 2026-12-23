import { DropdownMenu, type DropdownMenuProps } from '@lobehub/ui';
import { memo, type PointerEvent as ReactPointerEvent, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import type { IBlockMenuRenderContext } from '@/plugins/block/service';

import { blockMenuContext, blockMenuServiceOf } from '../core/block-menu';
import type { Slot } from '../core/layout';
import type { EditorRecycler } from '../core/recycler';
import { styles } from './style';

/** Pointer travel below which a press on the handle is a click (menu), not a drag. */
const CLICK_SLOP = 4;

/** The drop position for a pointer at `clientY`: before the row under it, or after its middle. */
function dropIndex(controller: EditorRecycler, clientY: number) {
  const index = controller.rowAt(clientY);
  const top = controller.canvas.getBoundingClientRect().top + controller.blockOffset(index);
  return clientY > top + controller.heights.values[index] / 2 ? index + 1 : index;
}

/**
 * The handle of one row on an editable virtualized surface. Dragging moves the row in the
 * document editor (keys and ids kept, so a collaboration binding records a move); the drop line
 * is placed from the height index, so a target that is not mounted can still be reached by
 * scrolling while dragging. A click opens the document editor's block menu for the row.
 */
export const BlockHandle = memo<{ controller: EditorRecycler; slot: Slot }>(
  ({ controller, slot }) => {
    const [drop, setDrop] = useState<number | null>(null);
    const [menu, setMenu] = useState<IBlockMenuRenderContext | null>(null);
    const items = useMemo<DropdownMenuProps['items']>(() => {
      if (!menu) return [];
      return (blockMenuServiceOf(controller)?.getMenus(menu) ?? []).map((item) => ({
        key: item.key,
        label: typeof item.label === 'function' ? item.label(menu) : item.label,
        onClick: () => {
          const index = slot.index;
          setMenu(null);
          item.onClick(menu);
          // An item that removed the row leaves focus nowhere; keep it on the page (Cmd+Z works).
          requestAnimationFrame(() => {
            if (controller.canvas.contains(document.activeElement)) return;
            controller.editing.focusBlock(
              Math.min(index, controller.rows.length - 1),
              false,
              false,
            );
          });
        },
      }));
    }, [controller, menu, slot]);

    const onPointerDown = (event: ReactPointerEvent) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const id = controller.rows[slot.index]?.id;
      if (!id) return;
      const start = { x: event.clientX, y: event.clientY };
      let dragging = false;
      const move = (next: PointerEvent) => {
        dragging ||= Math.hypot(next.clientX - start.x, next.clientY - start.y) >= CLICK_SLOP;
        if (dragging) setDrop(dropIndex(controller, next.clientY));
      };
      const stop = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', stop);
        setDrop(null);
      };
      const end = (next: PointerEvent) => {
        stop();
        if (dragging) controller.moveBlocks([id], dropIndex(controller, next.clientY));
        else if (blockMenuServiceOf(controller)) setMenu(blockMenuContext(controller, slot));
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', stop);
    };
    const handle = (
      <div
        aria-label="Drag to move block, click for block actions"
        className={styles.handle}
        contentEditable={false}
        data-virtual-block-handle=""
        onPointerDown={onPointerDown}
        role="button"
        tabIndex={-1}
      />
    );
    return (
      <>
        {menu ? (
          <DropdownMenu
            items={items}
            // The menu opens from a click on the handle (a press without travel), not a press.
            onOpenChange={(open) => !open && setMenu(null)}
            open
            placement={'leftTop'}
            positionerProps={{ style: { zIndex: 1000 } }}
          >
            {handle}
          </DropdownMenu>
        ) : (
          handle
        )}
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
