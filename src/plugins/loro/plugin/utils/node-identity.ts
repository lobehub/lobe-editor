import {
  $getRoot,
  $isElementNode,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
} from 'lexical';

import {
  $clearNodeId,
  $getNodeId,
  $normalizeNodeIds,
  $setNodeId,
  isValidContentNodeId,
} from '@/plugins/common/node/node-id';
import { $getNodeIdentityPolicy } from '@/plugins/common/node/node-identity-policy';

import type { LoroBinding } from '../../binding';
import { TREE_NAME } from '../../binding/state';
import { LORO_LOCAL_ORIGIN_PREFIX } from './history';

export const LORO_NODE_ID_ORIGIN = `${LORO_LOCAL_ORIGIN_PREFIX}node-id`;

const storedNodeId = (binding: LoroBinding, node: LexicalNode): string | undefined => {
  const id = binding.idOf(node.getKey());
  if (id === undefined) return undefined;
  const tree = binding.doc.getTree(TREE_NAME);
  if (!tree.has(id)) return undefined;
  const state = tree.getNodeByID(id)?.data.get('$') as
    { properties?: { nodeId?: unknown } } | undefined;
  const nodeId = state?.properties?.nodeId;
  return isValidContentNodeId(nodeId) ? nodeId : undefined;
};

/**
 * Settle `$.properties.nodeId` after a pull so every peer agrees on it.
 *
 * Ids normally travel with the node: the peer that creates a block mints its id before
 * the binding writes it. A pulled block can still arrive without one (a writer without
 * the node-id transform) or share one with another block (two peers pasting the same
 * block). Lexical's own transform would then mint a random id on each peer, and the
 * pull never writes it back. Here the Loro TreeID decides instead: it is the same on
 * every peer, so all of them compute and write the same repair, which merges cleanly.
 */
export function reconcileLoroNodeIds(
  editor: LexicalEditor,
  binding: LoroBinding,
  /** The nodes a pull touched; checks every node when omitted. */
  pulledKeys?: ReadonlySet<NodeKey>,
): void {
  const issues = editor.getEditorState().read(
    () => {
      const policy = $getNodeIdentityPolicy();
      const seen = new Map<string, number>();
      let found = false;
      const visit = (node: LexicalNode) => {
        if (policy.isIdentityNode(node) && binding.idOf(node.getKey()) !== undefined) {
          const local = $getNodeId(node);
          // Reading Loro data is the costly part: only nodes the pull touched can differ.
          if (!pulledKeys || pulledKeys.has(node.getKey())) {
            const stored = storedNodeId(binding, node);
            if (stored === undefined || stored !== local) found = true;
          }
          if (local !== undefined) seen.set(local, (seen.get(local) ?? 0) + 1);
        }
        if ($isElementNode(node)) node.getChildren().forEach(visit);
      };
      visit($getRoot());
      return found || [...seen.values()].some((count) => count > 1);
    },
    { editor },
  );
  if (!issues) return;

  binding.withCommitOrigin(LORO_NODE_ID_ORIGIN, () =>
    editor.update(
      () => {
        const policy = $getNodeIdentityPolicy();
        // Start again from what the document holds, then repair it the same way everywhere.
        const restore = (node: LexicalNode) => {
          if (policy.isIdentityNode(node) && binding.idOf(node.getKey()) !== undefined) {
            const stored = storedNodeId(binding, node);
            if (stored !== $getNodeId(node)) {
              if (stored === undefined) $clearNodeId(node);
              else $setNodeId(node, stored);
            }
          }
          if ($isElementNode(node)) node.getChildren().forEach(restore);
        };
        restore($getRoot());
        $normalizeNodeIds($getRoot(), {
          stableDuplicateRepair: true,
          stableOwnershipKey: (node) => binding.idOf(node.getKey()),
        });
      },
      { discrete: true },
    ),
  );
}
