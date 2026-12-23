// Ported from @haklex/rich-collab-loro (MIT, https://github.com/Innei/haklex).
import {
  $getNodeByKey,
  $isElementNode,
  $isTextNode,
  HISTORIC_TAG,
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
/** The origin loro-crdt gives the commits its UndoManager makes. */
export const LORO_UNDO_ORIGIN = 'undo';

export interface LoroBinding {
  readonly doc: LoroDoc;
  dispose: () => void;
  idOf: (key: NodeKey) => TreeID | undefined;
  /**
   * Import a remote update. Imports made straight on the doc are read too, but only this
   * path can tag a fresh agent change with {@link AGENT_WRITE_TAG}.
   */
  import: (bytes: Uint8Array) => void;
  keyOf: (id: TreeID) => NodeKey | undefined;
  /**
   * Stop writing editor updates to Loro until the returned function runs, for a
   * wholesale state replacement the caller reconciles itself.
   */
  pause: () => () => void;
  /** Re-read the whole document from Loro into the editor. */
  pullFull: () => void;
  /** Run editor updates whose commits carry \`origin\` (an UndoManager can exclude them). */
  withCommitOrigin: <T>(origin: string, run: () => T) => T;
}

export interface LoroBindingOptions {
  agentLiveWindowSeconds?: number;
  commitMessage?: string;
  /**
   * Called after a remote change has been read into the editor and committed, with the
   * nodes it created or re-read from Loro data.
   */
  onPull?: (pulledKeys: ReadonlySet<NodeKey>) => void;
}

export function createLoroBinding(
  editor: LexicalEditor,
  doc: LoroDoc,
  options: LoroBindingOptions = {},
): LoroBinding {
  const tree = doc.getTree(TREE_NAME);
  tree.enableFractionalIndex(0);
  const s = createBindingState(tree);
  let commitOrigin: string | undefined;
  const { pushFull, pushIncremental } = createPusher(
    s,
    editor,
    doc,
    () => options.commitMessage,
    () => commitOrigin,
  );
  const { pullFull, pullIncremental } = createPuller(s, editor, (pulled) =>
    options.onPull?.(pulled),
  );

  let capturing = false;
  let paused = 0;
  let capturedBatches: LoroEventBatch[] = [];

  const unsubscribeDoc = doc.subscribe((batch) => {
    if (capturing) {
      capturedBatches.push(batch);
      return;
    }
    // Changes that reach the doc without the editor: an import a provider made on the doc
    // itself, an UndoManager step, or a checkout.
    if (batch.by === 'checkout') {
      pullFull();
    } else if (batch.by === 'import') {
      pullIncremental(false, [batch]);
    } else if (batch.origin === LORO_UNDO_ORIGIN) {
      pullIncremental(false, [batch], [HISTORIC_TAG]);
    }
  });

  const unregisterEditor = editor.registerUpdateListener(
    ({ dirtyElements, dirtyLeaves, editorState, prevEditorState, tags }) => {
      if (paused > 0) return;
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
                continue;
              }
              // Same size, other nodes: a transform wrapped them (a table cell's text into a
              // paragraph under Lexical 0.54).
              const expected = audit.children.get(parentKey);
              if (
                expected &&
                parent.getChildrenKeys().some((key, index) => key !== expected[index])
              ) {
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
    doc,
    dispose: () => {
      unregisterEditor();
      unsubscribeDoc();
    },
    idOf: (key) => s.keyToId.get(key),
    keyOf: (id) => s.idToKey.get(id),
    pause: () => {
      paused += 1;
      let done = false;
      return () => {
        if (done) return;
        done = true;
        paused -= 1;
      };
    },
    pullFull: () => pullFull(),
    withCommitOrigin: (origin, run) => {
      const previous = commitOrigin;
      commitOrigin = origin;
      try {
        return run();
      } finally {
        commitOrigin = previous;
      }
    },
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
