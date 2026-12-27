import {
  $getRoot,
  COMMAND_PRIORITY_CRITICAL,
  createCommand,
  type LexicalCommand,
  type LexicalEditor,
  type NodeKey,
} from 'lexical';
import { LoroDoc } from 'loro-crdt';

import { KernelPlugin } from '@/editor-kernel/plugin';
import { $normalizeNodeIds } from '@/plugins/common/node/node-id';
import type {
  IDocumentOptions,
  IEditorKernel,
  IEditorPlugin,
  IEditorPluginConstructor,
} from '@/types';

import { $reconcileRoot, createLoroBinding, type LoroBinding, TREE_NAME } from '../binding';
import { ILoroService, type LoroCursor, type LoroPluginState, LoroService } from '../service';
import { LoroAwareness } from './awareness';
import type { LoroPluginOptions, LoroProvider } from './types';
import { LORO_LOCAL_ORIGIN_PREFIX, type LoroHistory, registerLoroHistory } from './utils/history';
import { reconcileLoroNodeIds } from './utils/node-identity';

export type * from './types';

function stripNodeIds(node: Record<string, any>): void {
  delete node.id;
  if (node.$?.properties) {
    delete node.$.properties.nodeId;
    if (Object.keys(node.$.properties).length === 0) delete node.$.properties;
    if (Object.keys(node.$).length === 0) delete node.$;
  }
  (node.children as Array<Record<string, any>> | undefined)?.forEach(stripNodeIds);
}

/** Dispatched with whether the provider is connected (`CONNECTED_COMMAND` for Loro). */
export const LORO_CONNECTED_COMMAND: LexicalCommand<boolean> =
  createCommand('LORO_CONNECTED_COMMAND');
/** Connect (`true`) or disconnect (`false`) the provider. */
export const LORO_TOGGLE_CONNECT_COMMAND: LexicalCommand<boolean> = createCommand(
  'LORO_TOGGLE_CONNECT_COMMAND',
);

/** Commits of a `setDocument` reconcile: not an undo step. */
export const LORO_DOCUMENT_ORIGIN = `${LORO_LOCAL_ORIGIN_PREFIX}document`;

export const LoroPlugin: IEditorPluginConstructor<LoroPluginOptions> = class
  extends KernelPlugin
  implements IEditorPlugin<LoroPluginOptions>
{
  static pluginName = 'LoroPlugin';
  // An island holds one block; its own binding would write that slice back as the whole
  // document. The binding stays on the document editor, which islands write their edits to.
  static virtualIsland = 'exclude' as const;

  private documentChanged: ((options?: IDocumentOptions) => void) | null = null;
  private documentChanging: (() => (() => void) | void) | null = null;
  private hasInitialized = false;
  private service = new LoroService();

  constructor(
    protected kernel: IEditorKernel,
    public config?: LoroPluginOptions,
  ) {
    super();
    kernel.registerServiceHotReload(ILoroService, this.service);
  }

  destroy(): void {
    super.destroy();
    this.documentChanged = null;
    this.documentChanging = null;
    this.service.setState(null);
  }

  onBeforeDocumentChange(): (() => void) | void {
    return this.documentChanging?.();
  }

  onDocumentChange(_type: string, _content: unknown, options?: IDocumentOptions): void {
    this.documentChanged?.(options);
  }

  onInit(editor: LexicalEditor): void {
    const config = this.config;
    if (!config?.id) throw new Error('LoroPlugin requires an "id".');
    if (this.hasInitialized) return;
    this.hasInitialized = true;

    const { agentLiveWindowSeconds, commitMessage, id, shouldBootstrap = true, undo = {} } = config;
    const doc = config.doc ?? new LoroDoc();
    const ownsAwareness = !config.awareness;
    const awareness = config.awareness ?? new LoroAwareness(doc.peerIdStr);
    const provider: LoroProvider | null = config.providerFactory?.(id, doc) ?? null;
    const tree = doc.getTree(TREE_NAME);
    const cursors = new Map<string, LoroCursor>();

    let binding: LoroBinding | null = null;
    let history: LoroHistory | null = null;
    // Headless use has no room to wait for.
    let synced = !provider;
    let connection: Promise<void> | void;
    let connected = false;

    const publish = () => {
      const state: LoroPluginState = {
        awareness,
        binding,
        cursors,
        doc,
        editor,
        id,
        provider,
        undoManager: history?.undoManager ?? null,
      };
      this.service.setState(state);
    };

    const bindingOptions = {
      agentLiveWindowSeconds,
      get commitMessage() {
        return typeof commitMessage === 'function' ? commitMessage() : commitMessage;
      },
      onPull: (pulledKeys: ReadonlySet<NodeKey>) => {
        if (binding) reconcileLoroNodeIds(editor, binding, pulledKeys);
      },
    };

    const bind = () => {
      if (binding || !synced) return;
      if (tree.roots().length === 0 && !shouldBootstrap) return;
      // An empty room is seeded from the editor; otherwise the room replaces it.
      const next = createLoroBinding(editor, doc, bindingOptions);
      binding = next;
      if (undo !== false) history = registerLoroHistory(editor, next, undo);
      reconcileLoroNodeIds(editor, next);
      publish();
    };

    const connect = () => {
      if (!provider || connected) return;
      connected = true;
      connection = provider.connect();
    };

    // An empty room that this editor must not seed binds once a peer fills it.
    const unsubscribeDoc = doc.subscribe((batch) => {
      if (!binding && batch.by === 'import') bind();
    });
    const unsubscribeLocal = doc.subscribeLocalUpdates((update) => provider?.sendUpdate(update));
    const unsubscribeAwareness = awareness.subscribeLocalUpdates((update) =>
      provider?.sendAwareness?.(update),
    );
    const reportAwareness = () => {
      this.service.setAwarenessUsers(
        Array.from(awareness.getStates(), ([clientId, state]) => ({ clientId, state })),
      );
    };
    awareness.on('update', reportAwareness);
    reportAwareness();

    if (provider) {
      const onUpdate = (update: Uint8Array) => {
        if (binding) binding.import(update);
        else doc.import(update);
      };
      const onAwareness = (update: Uint8Array) => awareness.apply(update);
      const onSync = (isSynced: boolean) => {
        if (!isSynced) return;
        synced = true;
        bind();
      };
      const onStatus = ({ status }: { status: string }) => {
        editor.dispatchCommand(LORO_CONNECTED_COMMAND, status === 'connected');
      };
      provider.on('update', onUpdate);
      provider.on('awareness', onAwareness);
      provider.on('sync', onSync);
      provider.on('status', onStatus);
      // Peers drop a presence that is not renewed within the store's timeout.
      const renew = setInterval(() => awareness.renewLocal(), awareness.timeoutMs / 2);
      this.register(() => {
        clearInterval(renew);
        provider.off('update', onUpdate);
        provider.off('awareness', onAwareness);
        provider.off('sync', onSync);
        provider.off('status', onStatus);
      });
      this.register(
        editor.registerCommand(
          LORO_TOGGLE_CONNECT_COMMAND,
          (shouldConnect) => {
            if (shouldConnect) provider.connect();
            else provider.disconnect();
            return true;
          },
          COMMAND_PRIORITY_CRITICAL,
        ),
      );
    }

    // The binding would write the replaced state as all-new nodes; reconcile it instead.
    this.documentChanging = () => binding?.pause();
    // setDocument replaces the editor state wholesale, which the binding cannot diff. Read
    // the room back, then reconcile the new document into it: only changed blocks become
    // ops, and an empty room (bootstrap) receives the whole document.
    this.documentChanged = (options) => {
      connect();
      if (!binding) {
        bind();
        return;
      }
      const target = structuredClone(editor.getEditorState().toJSON().root);
      // A load that did not keep ids minted fresh ones; blocks it did not change keep theirs.
      if (!options?.keepId) stripNodeIds(target);
      binding.pullFull();
      const current = binding;
      // The loaded document is written as it was stored: transforms would normalise it here
      // and seed the room with blocks the stored document does not have.
      current.withCommitOrigin(LORO_DOCUMENT_ORIGIN, () =>
        editor.update(
          () => {
            $reconcileRoot(target, { parsed: true });
            // The node-id transform does not run here; mint what the load left without one.
            $normalizeNodeIds($getRoot());
          },
          { discrete: true, skipTransforms: true },
        ),
      );
      if (!options?.keepHistory) history?.undoManager.clear();
    };

    publish();
    bind();

    this.register(() => {
      // Tell peers this editor left before the transport goes away.
      awareness.setLocalState(null);
      awareness.flush();
      unsubscribeDoc();
      unsubscribeLocal();
      unsubscribeAwareness();
      awareness.off('update', reportAwareness);
      history?.dispose();
      binding?.dispose();
      if (provider) {
        if (connection) void connection.then(() => provider.disconnect());
        else if (connected) provider.disconnect();
      }
      if (ownsAwareness) awareness.destroy();
      this.service.setState(null);
    });
  }
};
