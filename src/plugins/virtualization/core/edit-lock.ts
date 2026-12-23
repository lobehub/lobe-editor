import {
  $getNodeByKey,
  $getRoot,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
} from 'lexical';

import {
  type CodemirrorEditLockProvider,
  ICodemirrorEditLockService,
} from '@/plugins/codemirror-block/service';
import type { IEditorKernel } from '@/types';

import { $blockIdOf } from './document';
import type { Island } from './island';
import { $nodeAtPath } from './points';
import type { EditorRecycler } from './recycler';

/** The top-level block holding `node` and the child path down to it. */
function $topAndPath(node: LexicalNode) {
  const path: number[] = [];
  let current = node;
  while (current.getParent() && current.getParent()!.getType() !== 'root') {
    path.unshift(current.getIndexWithinParent());
    current = current.getParent()!;
  }
  return current.getParent() ? { index: current.getIndexWithinParent(), path } : null;
}

/**
 * CodeMirror blocks in an island take their edit lock from the document editor, where the
 * collaboration plugin registers its lock provider (ReactLoroPlugin, the Yjs plugin): the island's
 * lock service gets a provider that maps the island's node key to the document editor's key of
 * the same block, which the collaboration provider then maps to a shared id.
 */
export function relayEditLock(host: EditorRecycler, island: Island, editor: LexicalEditor) {
  const target = host.masterKernel?.requireService(ICodemirrorEditLockService);
  const own = (island.kernel as IEditorKernel).requireService(ICodemirrorEditLockService);
  if (!target || !own || target === own) return () => {};
  /** Keys this island locked, so a release finds the block after the island rebinds. */
  const held = new Map<NodeKey, NodeKey>();

  const documentKey = (key: NodeKey): NodeKey | null => {
    const at = editor.read(() => {
      const node = $getNodeByKey(key);
      return node ? $topAndPath(node) : null;
    });
    const id = at && island.ids[at.index];
    const index = id ? host.indices.get(id) : undefined;
    if (!at || !id || index === undefined) return null;
    return host.master.read(() => {
      const top = $getRoot().getChildAtIndex(index);
      if (!top || $blockIdOf(top) !== id) return null;
      return $nodeAtPath(top, at.path)?.getKey() ?? null;
    });
  };

  const provider: CodemirrorEditLockProvider = {
    acquireLock: (key, label) => {
      const mapped = documentKey(key);
      if (!mapped) return true;
      if (!target.acquireLock(mapped, label)) return false;
      held.set(key, mapped);
      return true;
    },
    getRemoteLockOwner: (key) => {
      const mapped = held.get(key) ?? documentKey(key);
      return mapped ? target.getRemoteLockOwner(mapped) : null;
    },
    releaseLock: (key) => {
      const mapped = held.get(key) ?? documentKey(key);
      held.delete(key);
      if (mapped) target.releaseLock(mapped);
    },
    subscribe: (listener) => {
      let ready = false;
      // The service calls a new subscriber at once; the island's service is told by registering.
      const stop = target.subscribe(() => ready && listener());
      ready = true;
      return stop;
    },
  };
  const unregister = own.registerProvider(provider);
  return () => {
    held.forEach((mapped) => target.releaseLock(mapped));
    held.clear();
    unregister();
  };
}
