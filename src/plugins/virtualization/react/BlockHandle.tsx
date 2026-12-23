import { DropdownMenu, type DropdownMenuProps } from '@lobehub/ui';
import { PlusIcon } from 'lucide-react';
import {
  memo,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useReducer,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { type IBlockMenuRenderContext, IBlockMenuService } from '@/plugins/block/service';
import type { IEditorKernel } from '@/types';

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
    // Action buttons ("+" to add a block below) are registered on the document editor's service.
    const service = blockMenuServiceOf(controller);
    const [, refresh] = useReducer((version: number) => version + 1, 0);
    useEffect(() => service?.subscribe(refresh), [service]);
    // The row's block (and so which buttons apply) is known once its island is bound: look again
    // when the pointer comes to the row, where the buttons show.
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    useEffect(() => {
      const row = anchor?.parentElement;
      row?.addEventListener('pointerenter', refresh);
      return () => row?.removeEventListener('pointerenter', refresh);
    }, [anchor]);
    const context = service ? blockMenuContext(controller, slot) : null;
    const buttons = context ? service!.getActionButtons(context) : [];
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
        ref={setAnchor}
        role="button"
        tabIndex={-1}
      />
    );
    const actions = buttons.length > 0 && (
      <div className={styles.actions} contentEditable={false}>
        {buttons.map((item) => {
          const title = typeof item.title === 'function' ? item.title(context!) : item.title;
          return (
            <button
              aria-label={title}
              className={styles.action}
              data-virtual-block-action={item.key}
              key={item.key}
              // Keep the caret in the island: the button acts on it.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                const current = blockMenuContext(controller, slot);
                if (!current) return;
                // The island's own plugin instance, when it registered the same button, owns the
                // state behind it (the slash menu it opens follows the island's keys).
                const own = (current.editor as IEditorKernel)
                  .requireService(IBlockMenuService)
                  ?.getActionButtons(current)
                  .find((button) => button.key === item.key);
                (own ?? item).onClick(current);
              }}
              tabIndex={-1}
              title={title}
              type="button"
            >
              {item.icon === 'plus' ? <PlusIcon size={14} /> : title}
            </button>
          );
        })}
      </div>
    );
    return (
      <>
        {actions}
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
