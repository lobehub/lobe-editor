// Ported from @haklex/rich-collab-loro (MIT, https://github.com/Innei/haklex).
import type { LexicalEditor, SerializedEditorState } from 'lexical';
import type { LoroDoc } from 'loro-crdt';

import { createLoroBinding } from './binding';
import { $reconcileRoot, type Frontiers } from './reconcile';

/**
 * Apply `target` as if it were written against `frontiers` (the version an agent read),
 * and return only the resulting ops: importing them merges with edits made since.
 */
export function editAtVersion(
  doc: LoroDoc,
  frontiers: Frontiers,
  createEditor: () => LexicalEditor,
  target: SerializedEditorState,
  commitMessage?: string,
): Uint8Array {
  const fork = doc.forkAt(frontiers);
  const editor = createEditor();
  const binding = createLoroBinding(editor, fork, { commitMessage });
  const from = fork.oplogVersion();
  editor.update(() => $reconcileRoot(target.root), { discrete: true });
  binding.dispose();
  return fork.export({ from, mode: 'update' });
}
