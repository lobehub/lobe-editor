import type { LexicalEditor } from 'lexical';

import { IFootnoteService } from '@/plugins/footnote/service';
import type { IEditorKernel } from '@/types';

import { relayEditLock } from './edit-lock';
import type { Island } from './island';
import type { EditorRecycler } from './recycler';

/**
 * Services whose state is the whole document's, not one block's, read in an island from the
 * document editor: footnote numbering and the CodeMirror edit lock.
 */
export function relayDocumentServices(
  host: EditorRecycler,
  island: Island,
  editor: LexicalEditor,
): () => void {
  const master = host.masterKernel as IEditorKernel | undefined;
  const own = island.kernel as IEditorKernel;
  const footnotes = master?.requireService(IFootnoteService);
  const stopFootnotes = footnotes
    ? own.requireService(IFootnoteService)?.follow?.(footnotes)
    : undefined;
  const stopLock = relayEditLock(host, island, editor);
  return () => {
    stopFootnotes?.();
    stopLock();
  };
}
