import { memo, useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import { LexicalErrorBoundary } from '@/editor-kernel/react/LexicalErrorBoundary';
import {
  createLexicalComposerContext,
  LexicalComposerContext,
  type LexicalComposerContextWithEditor,
} from '@/editor-kernel/react/react-context';
import { useDecorators } from '@/editor-kernel/react/useDecorators';
import type { IEditor } from '@/types';

import type { Slot } from '../core/layout';
import type { EditorRecycler } from '../core/recycler';
import { BlockHandle } from './BlockHandle';
import { styles } from './style';

const IslandDecorators = memo<{ kernel: IEditor }>(({ kernel }) => {
  const decorators = useDecorators(kernel, LexicalErrorBoundary);
  return <>{decorators}</>;
});
IslandDecorators.displayName = 'IslandDecorators';

interface IslandSlotProps {
  className?: string;
  controller: EditorRecycler;
  /** The island accepts edits (see `EditorVirtualizationOptions.editable`). */
  editable?: boolean;
  slot: Slot;
}

/**
 * One recycled island: a Kernel editor attached to its own root (editable or read-only), rendered
 * into a host element the recycler places in the canvas (or parks, detached, while preserved).
 */
export function IslandSlot({ className, controller, editable = false, slot }: IslandSlotProps) {
  const island = controller.island(slot);
  const { kernel } = island;
  const row = controller.rows[slot.index];
  const [host] = useState(() => {
    const element = document.createElement('div');
    element.style.display = 'contents';
    return element;
  });
  const mounted = slot.active || controller.preserve.has(slot.id);
  // Decorators read the kernel through the composer context: give them the island's.
  const composer = useMemo<LexicalComposerContextWithEditor>(
    () => [kernel, createLexicalComposerContext(null, null)],
    [kernel],
  );
  const slotRef = useCallback(
    (element: HTMLDivElement | null) => controller.attach(slot, element),
    [controller, slot],
  );
  const rootRef = useCallback(
    (element: HTMLDivElement | null) => {
      if (element && kernel.getRootElement() !== element) kernel.setRootElement(element, editable);
    },
    [editable, kernel],
  );
  useLayoutEffect(() => controller.commitSlot(slot, host, mounted));
  useLayoutEffect(() => () => host.remove(), [host]);
  return createPortal(
    <div
      className={styles.slot}
      data-pool={slot.pool}
      data-virtual-editor-block={slot.active ? row?.id : undefined}
      data-virtual-editor-slot={slot.id}
      ref={slotRef}
      style={{
        display: slot.active ? undefined : 'none',
        transform: `translateY(${controller.slotOffset(slot)}px)`,
      }}
    >
      <LexicalComposerContext value={composer}>
        <div
          className={className}
          contentEditable={editable}
          data-virtual-editor-content=""
          ref={rootRef}
          suppressContentEditableWarning
        />
        <IslandDecorators kernel={kernel} />
      </LexicalComposerContext>
      {editable && slot.active && <BlockHandle controller={controller} slot={slot} />}
    </div>,
    host,
    String(slot.id),
  );
}
