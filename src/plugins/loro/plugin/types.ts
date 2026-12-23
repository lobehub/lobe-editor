import type { LoroDoc } from 'loro-crdt';

import type { LoroAwareness } from './awareness';

/**
 * Transport between a Loro document and its room, the Loro counterpart of the Yjs
 * `Provider` the Yjs plugin takes. The plugin sends every local update and awareness
 * change through it; the provider reports the room back as events:
 *
 * - `sync` `(synced: boolean)`: the room's state has been imported (a snapshot, or the
 *   updates since this doc's version). The binding starts only after the first `true`.
 * - `update` `(update: Uint8Array)`: a remote Loro update to import. A provider may
 *   instead import into the doc itself; the binding reads those imports as well.
 * - `awareness` `(update: Uint8Array)`: a remote EphemeralStore update.
 * - `status` `({ status })`: `'connected'` or anything else, as with Yjs providers.
 */
export interface LoroProvider {
  connect: () => Promise<void> | void;
  disconnect: () => void;
  off: (type: LoroProviderEvent, listener: (...args: any[]) => void) => void;
  on: (type: LoroProviderEvent, listener: (...args: any[]) => void) => void;
  /** An EphemeralStore update with this peer's presence (cursor, name, color). */
  sendAwareness?: (update: Uint8Array) => void;
  /** A Loro update this peer made, to send to the room. */
  sendUpdate: (update: Uint8Array) => void;
}

export type LoroProviderEvent = 'awareness' | 'status' | 'sync' | 'update';

export type LoroProviderFactory = (id: string, doc: LoroDoc) => LoroProvider;

export interface LoroUndoOptions {
  /** Edits closer together than this are undone as one step. @default 500 */
  mergeInterval?: number;
  /** @default 100 */
  maxUndoSteps?: number;
}

export interface LoroPluginOptions {
  /** Agent commits younger than this get `AGENT_WRITE_TAG` when imported. @default 15 */
  agentLiveWindowSeconds?: number;
  /** Presence store; pass one to read or publish awareness before the editor mounts. */
  awareness?: LoroAwareness;
  /**
   * Message recorded on every local commit, read live (a getter can follow the signed-in
   * user). Messages starting with `agent:` mark agent writes.
   */
  commitMessage?: string | (() => string | undefined);
  /** The shared document. Created when omitted. */
  doc?: LoroDoc;
  /** Room id, as with the Yjs plugin; it names the cursor highlight for this editor. */
  id: string;
  /**
   * Omit for headless use (a server fork): the doc is then treated as synced at once.
   */
  providerFactory?: LoroProviderFactory;
  /**
   * Seed an empty room from the editor's document. Without it an empty room waits for a
   * peer to fill it before the editor binds.
   * @default true
   */
  shouldBootstrap?: boolean;
  /** Loro UndoManager settings, or `false` to keep lobe-editor's own history. */
  undo?: LoroUndoOptions | false;
}
