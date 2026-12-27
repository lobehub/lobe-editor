import { $getRoot } from 'lexical';

import { type IBlockMenuRenderContext, IBlockMenuService } from '@/plugins/block/service';
import type { IEditor, IEditorKernel } from '@/types';

import type { Slot } from './layout';
import type { EditorRecycler } from './recycler';

/**
 * The block menu context of a mounted row: its block element and node key in the island that
 * renders it, with the island's kernel, so the menu items (registered on the document editor's
 * service) edit the island, which writes the change back to the document editor.
 */
export function blockMenuContext(host: EditorRecycler, slot: Slot): IBlockMenuRenderContext | null {
  const island = host.islands.get(slot.id);
  const editor = island?.kernel.getLexicalEditor();
  const id = host.rows[slot.index]?.id;
  const position = id === undefined ? -1 : (island?.ids.indexOf(id) ?? -1);
  if (!island || !editor || position < 0) return null;
  // The committed state, without flushing pending updates: this runs while rendering.
  const blockId = editor
    .getEditorState()
    .read(() => $getRoot().getChildAtIndex(position)?.getKey() ?? null);
  const blockElement = blockId ? editor.getElementByKey(blockId) : null;
  if (!blockId || !blockElement) return null;
  return { blockElement, blockId, editor: island.kernel as IEditor };
}

/** The document editor's block menu service, where plugins and the app register items. */
export const blockMenuServiceOf = (host: EditorRecycler) =>
  (host.masterKernel as IEditorKernel | undefined)?.requireService(IBlockMenuService) ?? null;
