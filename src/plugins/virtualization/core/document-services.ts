import { mergeRegister } from '@lexical/utils';
import {
  $getNodeByKey,
  $isRootNode,
  COMMAND_PRIORITY_CRITICAL,
  type LexicalCommand,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';

import { getKernelFromEditor } from '@/editor-kernel/utils';
import {
  FOOTNOTE_JUMP_TO_DEFINITION_COMMAND,
  FOOTNOTE_JUMP_TO_REFERENCE_COMMAND,
} from '@/plugins/footnote/command';
import { IFootnoteService } from '@/plugins/footnote/service';
import { $collectFootnotes, $findFootnoteDefinition } from '@/plugins/footnote/utils';
import type { IEditorKernel } from '@/types';

import type { Island } from './recycler';

interface DocumentHost {
  readonly master: LexicalEditor;
  scrollTo(index: number): void;
}

/** Index of the top-level block holding `node` (past shadow roots such as a footnote section). */
function topIndexOf(node: LexicalNode | null) {
  let current = node;
  while (current?.getParent() && !$isRootNode(current.getParent())) current = current.getParent();
  return current?.getParent() ? current.getIndexWithinParent() : undefined;
}

/**
 * State that belongs to the whole document, not one block, read in an island from the document
 * editor. Footnotes: an island holds one block, so on its own it finds no definition for a
 * reference in another block and numbers its references from 1. It follows the document editor's
 * footnote service instead, and a jump to a definition or back to a reference scrolls the surface
 * to the block holding it.
 */
export function relayDocumentServices(host: DocumentHost, island: Island): () => void {
  const editor = island.kernel.getLexicalEditor();
  const master = getKernelFromEditor(host.master) as IEditorKernel | undefined;
  const source = master?.requireService(IFootnoteService);
  const stopFootnotes = source
    ? (island.kernel as unknown as IEditorKernel).requireService(IFootnoteService)?.follow?.(source)
    : undefined;
  if (!editor) return () => stopFootnotes?.();

  const relay = (
    command: LexicalCommand<string>,
    target: (identifier: string) => LexicalNode | null,
  ) =>
    editor.registerCommand(
      command,
      (identifier) => {
        const index = host.master.read(() => topIndexOf(target(identifier)));
        if (index !== undefined) host.scrollTo(index);
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    );

  const stopCommands = mergeRegister(
    relay(FOOTNOTE_JUMP_TO_DEFINITION_COMMAND, (identifier) => $findFootnoteDefinition(identifier)),
    relay(FOOTNOTE_JUMP_TO_REFERENCE_COMMAND, (identifier) => {
      const key = $collectFootnotes().references.get(identifier)?.[0];
      return key ? $getNodeByKey(key) : null;
    }),
  );
  return () => {
    stopFootnotes?.();
    stopCommands();
  };
}
