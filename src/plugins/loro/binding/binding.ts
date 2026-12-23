// Ported from @haklex/rich-collab-loro (MIT, https://github.com/Innei/haklex).
import {
  $getNodeByKey,
  $isElementNode,
  $isTextNode,
  type LexicalEditor,
  type NodeKey,
} from 'lexical';
import type { ImportStatus, LoroDoc, LoroEventBatch, TreeID } from 'loro-crdt';

import { createPuller } from './pull';
import { createPusher } from './push';
import { COLLAB_TAG, createBindingState, TREE_NAME } from './state';

export { AGENT_WRITE_TAG, COLLAB_TAG, TREE_NAME } from './state';

const AGENT_MESSAGE_PREFIX = 'agent:';
const AGENT_LIVE_WINDOW_SECONDS = 15;

export interface LoroBinding {
  dispose: () => void;
  idOf: (key: NodeKey) => TreeID | undefined;
  import: (bytes: Uint8Array) => void;
  keyOf: (id: TreeID) => NodeKey | undefined;
}

export interface LoroBindingOptions {
  agentLiveWindowSeconds?: number;
  commitMessage?: string;
}

export function createLoroBinding(
  editor: LexicalEditor,
  doc: LoroDoc,
  options: LoroBindingOptions = {},
): LoroBinding {
  const tree = doc.getTree(TREE_NAME);
  tree.enableFractionalIndex(0);
  const s = createBindingState(tree);
  const { pushFull, pushIncremental } = createPusher(s, editor, doc, () => options.commitMessage);
  const { pullFull, pullIncremental } = createPuller(s, editor);

  let capturing = false;
  let capturedBatches: LoroEventBatch[] = [];

  const unsubscribeDoc = doc.subscribe((batch) => {
    if (capturing) capturedBatches.push(batch);
  });

  const unregisterEditor = editor.registerUpdateListener(
    ({ dirtyElements, dirtyLeaves, editorState, prevEditorState, tags }) => {
      if (tags.has(COLLAB_TAG)) {
        const audit = s.activePullAudit;
        if (audit && (audit.parents.size > 0 || audit.texts.size > 0)) {
          s.activePullAudit = null;
          editorState.read(() => {
            const markNormalized = (parentKey: NodeKey) => {
              s.pendingLocalSyncParents.add(parentKey);
              const parentId = s.keyToId.get(parentKey);
              if (parentId !== undefined) s.normalizedParentIds.add(parentId);
            };
            for (const [parentKey, expectedSize] of audit.parents) {
              const parent = $getNodeByKey(parentKey);
              if (!parent || !$isElementNode(parent) || parent.getChildrenSize() !== expectedSize) {
                markNormalized(parentKey);
              }
            }
            for (const [textKey, expectedText] of audit.texts) {
              const node = $getNodeByKey(textKey);
              if (!node || !$isTextNode(node) || node.getTextContent() !== expectedText) {
                const parentKey = node?.getParent()?.getKey() ?? audit.textParents.get(textKey);
                if (parentKey) markNormalized(parentKey);
              }
            }
          });
        }
        return;
      }
      if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
      pushIncremental(dirtyElements, dirtyLeaves, prevEditorState);
    },
  );

  if (tree.roots().length > 0) pullFull();
  else pushFull();

  return {
    dispose: () => {
      unregisterEditor();
      unsubscribeDoc();
    },
    idOf: (key) => s.keyToId.get(key),
    keyOf: (id) => s.idToKey.get(id),
    import: (bytes) => {
      capturing = true;
      capturedBatches = [];
      let status: ImportStatus;
      try {
        status = doc.import(bytes);
      } finally {
        capturing = false;
      }
      const batches = capturedBatches;
      capturedBatches = [];
      const agent = hasLiveAgentChange(
        doc,
        status,
        options.agentLiveWindowSeconds ?? AGENT_LIVE_WINDOW_SECONDS,
      );
      if (batches.length === 0 && status.success.size === 0) return;
      pullIncremental(agent, batches);
    },
  };
}

function hasLiveAgentChange(doc: LoroDoc, status: ImportStatus, windowSeconds: number): boolean {
  const oldest = Date.now() / 1000 - windowSeconds;
  for (const [peer, span] of status.success) {
    let counter = span.start;
    while (counter < span.end) {
      const change = doc.getChangeAt({ peer, counter });
      if (change.message?.startsWith(AGENT_MESSAGE_PREFIX) && change.timestamp >= oldest) {
        return true;
      }
      counter = change.counter + change.length;
    }
  }
  return false;
}
