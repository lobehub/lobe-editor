import {
  $getNodeByKey,
  $isRootNode,
  COMMAND_PRIORITY_CRITICAL,
  type LexicalCommand,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';

import {
  FOOTNOTE_JUMP_TO_DEFINITION_COMMAND,
  FOOTNOTE_JUMP_TO_REFERENCE_COMMAND,
  INSERT_FOOTNOTE_COMMAND,
} from '@/plugins/footnote/command';
import { IFootnoteService } from '@/plugins/footnote/service';
import { $collectFootnotes, $findFootnoteDefinition } from '@/plugins/footnote/utils';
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
  const stopCommands = relayFootnoteCommands(host, editor);
  return () => {
    stopFootnotes?.();
    stopLock();
    stopCommands();
  };
}

/** Index of the top-level block holding `node` (past shadow roots such as a footnote section). */
function topIndexOf(node: LexicalNode | null) {
  let current = node;
  while (current?.getParent() && !$isRootNode(current.getParent())) current = current.getParent();
  return current?.getParent() ? current.getIndexWithinParent() : undefined;
}

/**
 * Footnote navigation and insertion work on the whole document, so an island hands them to the
 * document editor: in one block, a jump finds no definition (and the editable command would
 * create a section in the block), an insert would start a second section. The document editor
 * runs them; the caret then follows its selection into the island rendering the target, and a
 * read-only surface scrolls the target into view.
 */
function relayFootnoteCommands(host: EditorRecycler, editor: LexicalEditor): () => void {
  const master = host.master;
  const relay = <P>(command: LexicalCommand<P>, target?: (payload: P) => LexicalNode | null) =>
    editor.registerCommand(
      command,
      (payload) => {
        if (host.options.editable) {
          master.dispatchCommand(command, payload);
          // Commit the document editor's pending update (a command's update is not discrete).
          master.read(() => {});
          host.editing.followDocumentSelection();
          return true;
        }
        const index = target && master.read(() => topIndexOf(target(payload)));
        if (index !== undefined && index !== null) host.scrollTo(index);
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
  const cleanups = [
    relay(INSERT_FOOTNOTE_COMMAND),
    relay(FOOTNOTE_JUMP_TO_DEFINITION_COMMAND, (identifier) => $findFootnoteDefinition(identifier)),
    relay(FOOTNOTE_JUMP_TO_REFERENCE_COMMAND, (identifier) => {
      const key = $collectFootnotes().references.get(identifier)?.[0];
      return key ? $getNodeByKey(key) : null;
    }),
  ];
  return () => cleanups.forEach((cleanup) => cleanup());
}
