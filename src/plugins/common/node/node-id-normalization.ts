import {
  $getEditor,
  $getNodeByKey,
  type EditorState,
  type LexicalEditor,
  type LexicalNode,
  RootNode,
} from 'lexical';

import { $getNodeId, $normalizeNodeIds } from './node-id';
import { $getNodeIdentityPolicy } from './node-identity-policy';

/** Lexical's dirty type of an update that replaced the state or marked every node (setEditorState). */
const FULL_RECONCILE = 2;

/**
 * True when every attached node written in the current update was attached in `previous` with the
 * same id and the same parent: no node is new, none changed or lost its id, none moved. Removed
 * nodes do not matter (removing cannot duplicate an id or leave one missing).
 */
function $writesKeepIdentities(editor: LexicalEditor, previous: EditorState): boolean {
  const policy = $getNodeIdentityPolicy();
  const written: Array<{ id: string; key: string; parent: string | null }> = [];
  for (const key of editor._cloneNotNeeded.keys()) {
    if (key === 'root') continue;
    const node = $getNodeByKey(key);
    // Detached: removed, or a node built to read fields from (never inserted).
    if (!node || !node.isAttached()) continue;
    if (!policy.isIdentityNode(node)) return false;
    const id = $getNodeId(node);
    if (!id) return false;
    written.push({ id, key, parent: node.getLatest().__parent });
  }
  if (written.length === 0) return true;
  return previous.read(
    () =>
      written.every(({ id, key, parent }) => {
        const node: LexicalNode | null = $getNodeByKey(key);
        return !!node && node.__parent === parent && node.isAttached() && $getNodeId(node) === id;
      }),
    { editor },
  );
}

/**
 * Registers id normalization (`$normalizeNodeIds`) as the root transform of `editor`. The full pass
 * walks every node; it only runs when the update could have broken an identity. After a state that
 * was normalized, an update whose written nodes all kept their id, parent and attachment (typing,
 * a format change) leaves ids exactly as the full pass would, so the pass is skipped: the work of
 * such an update is proportional to what it wrote, not to the document.
 */
export function registerNodeIdNormalization(editor: LexicalEditor): () => void {
  /** The last state known to be normalized; `base` when it was derived from `base` without a full pass. */
  let normalized: { base: EditorState | null; state: EditorState } | null = null;
  const stopTransform = editor.registerNodeTransform(RootNode, (root) => {
    const active = $getEditor();
    const previous = active._editorState;
    const pending = active._pendingEditorState;
    if (!pending) return $normalizeNodeIds(root);
    const fromNormalized =
      !!normalized &&
      (normalized.state === previous ||
        // The transform runs again in the same update after other transforms wrote nodes.
        (normalized.state === pending && normalized.base === previous));
    if (
      fromNormalized &&
      active._dirtyType !== FULL_RECONCILE &&
      active._compositionKey === null &&
      $writesKeepIdentities(active, previous)
    ) {
      normalized = { base: previous, state: pending };
      return;
    }
    $normalizeNodeIds(root);
    normalized = { base: null, state: pending };
  });
  const stopListener = editor.registerUpdateListener(
    ({ dirtyElements, dirtyLeaves, editorState, prevEditorState }) => {
      if (normalized?.state === editorState) return;
      // A selection-only update keeps every node; any other update the transform did not see
      // (transforms skipped, a state loaded as stored) needs the full pass next time.
      normalized =
        normalized?.state === prevEditorState && dirtyElements.size === 0 && dirtyLeaves.size === 0
          ? { base: null, state: editorState }
          : null;
    },
  );
  return () => {
    stopTransform();
    stopListener();
  };
}
