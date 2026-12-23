import type { LexicalEditor, NodeKey } from 'lexical';
import { $getRoot } from 'lexical';
import type { LoroDoc, LoroMap, TreeID, UndoManager } from 'loro-crdt';

import { $applyStoredStateNormalizers } from '@/editor-kernel/utils';
import {
  $normalizeNodeIds,
  inheritMissingSerializedNodeIds,
  migrateSerializedNodeIds,
} from '@/plugins/common/node/node-id';
import type { IServiceID } from '@/types';

import { $reconcileRoot, LORO_UNDO_ORIGIN, type LoroBinding } from '../binding';
import type { LoroAwareness, LoroUserState } from '../plugin/awareness';
import type { LoroProvider } from '../plugin/types';
import { LORO_LOCAL_ORIGIN_PREFIX } from '../plugin/utils/history';

/** The map that holds page metadata beside the tree, as `doc.getMap('meta')` does in Yjs. */
export const LORO_META_KEY = 'meta';
const TITLE_KEY = 'title';
/** Origin of `setTitle` commits, which the editor's UndoManager skips. */
export const LORO_META_ORIGIN = `${LORO_LOCAL_ORIGIN_PREFIX}meta`;

export interface LoroAwarenessUser {
  clientId: string;
  state: LoroUserState;
}

/** A remote peer's caret and selection overlay, shaped like @lexical/yjs's `Cursor`. */
export interface LoroCursor {
  color: string;
  name: string;
  selection: null | {
    anchor: { key: NodeKey; offset: number };
    caret: HTMLElement;
    color: string;
    focus: { key: NodeKey; offset: number };
    name: HTMLSpanElement;
    selections: HTMLElement[];
  };
}

export interface LoroPluginState {
  awareness: LoroAwareness;
  /** Null until the provider has synced and the editor is bound to the doc. */
  binding: LoroBinding | null;
  /** Remote cursors by client id; the React plugin renders and fills them. */
  cursors: Map<string, LoroCursor>;
  doc: LoroDoc;
  editor: LexicalEditor;
  id: string;
  provider: LoroProvider | null;
  undoManager: UndoManager | null;
}

type StateListener = (state: LoroPluginState | null) => void;
type AwarenessUsersListener = (users: LoroAwarenessUser[]) => void;

const comparable = (state: { toJSON: () => unknown }) => JSON.stringify(state.toJSON());

export class LoroService {
  private awarenessUsers: LoroAwarenessUser[] = [];
  private awarenessUsersListeners = new Set<AwarenessUsersListener>();
  private listeners = new Set<StateListener>();
  private state: LoroPluginState | null = null;

  getAwarenessUsers(): LoroAwarenessUser[] {
    return this.awarenessUsers;
  }

  getState(): LoroPluginState | null {
    return this.state;
  }

  /**
   * Replace the shared document with a server-produced editor snapshot.
   *
   * The snapshot is reconciled into the bound editor, so only the blocks that differ
   * become Loro ops: unchanged blocks keep their TreeIDs and node ids, and a peer's
   * concurrent edit inside an untouched block survives. A second client applying the
   * same snapshot after the first one's change arrived changes nothing.
   *
   * @returns whether the shared document was changed
   */
  applyExternalEditorData(editorData: Record<string, unknown>): boolean {
    const state = this.state;
    if (!state?.binding) return false;
    const { editor } = state;

    const previous = editor.getEditorState();
    const snapshot = structuredClone(editorData) as { root?: unknown };
    migrateSerializedNodeIds(snapshot.root);
    inheritMissingSerializedNodeIds((previous.toJSON() as { root?: unknown }).root, snapshot.root);
    const next = editor.parseEditorState(JSON.stringify(snapshot), () => {
      $applyStoredStateNormalizers(editor);
      $normalizeNodeIds($getRoot(), { stableDuplicateRepair: true });
    });
    if (comparable(previous) === comparable(next)) return false;

    const target = next.toJSON().root;
    // Written as parsed (a stored load), not normalised again by transforms.
    editor.update(() => $reconcileRoot(target, { parsed: true }), {
      discrete: true,
      skipTransforms: true,
    });
    return comparable(previous) !== comparable(editor.getEditorState());
  }

  /** The metadata map (title and other page fields) of the shared document. */
  getMeta(): LoroMap | undefined {
    return this.state?.doc.getMap(LORO_META_KEY);
  }

  getTitle(): string | undefined {
    const title = this.getMeta()?.get(TITLE_KEY);
    return typeof title === 'string' ? title : undefined;
  }

  /** The Loro TreeID of a Lexical node: stable across peers and forks of the room. */
  getTreeId(nodeKey: NodeKey): TreeID | undefined {
    return this.state?.binding?.idOf(nodeKey);
  }

  getNodeKey(treeId: TreeID): NodeKey | undefined {
    return this.state?.binding?.keyOf(treeId);
  }

  setAwarenessUsers(users: LoroAwarenessUser[]): void {
    this.awarenessUsers = users;
    this.awarenessUsersListeners.forEach((listener) => listener(users));
  }

  setState(state: LoroPluginState | null): void {
    this.state = state;
    this.listeners.forEach((listener) => listener(state));
  }

  /** Write the title (a local change the provider sends like any other). */
  setTitle(title: string): void {
    const state = this.state;
    if (!state) return;
    const meta = state.doc.getMap(LORO_META_KEY);
    if (meta.get(TITLE_KEY) === title) return;
    meta.set(TITLE_KEY, title);
    // Not an undo step: Cmd+Z in the body must not rename the page behind the title field.
    state.doc.commit({ origin: LORO_META_ORIGIN });
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeAwarenessUsers(listener: AwarenessUsersListener): () => void {
    this.awarenessUsersListeners.add(listener);
    listener(this.awarenessUsers);
    return () => {
      this.awarenessUsersListeners.delete(listener);
    };
  }

  /**
   * Titles this peer did not set itself: from other peers, and from an undo or redo of a
   * meta write made outside `setTitle` (`setTitle` is never an undo step).
   */
  subscribeTitle(listener: (title: string) => void): () => void {
    const meta = this.getMeta();
    if (!meta) return () => {};
    return meta.subscribe((batch) => {
      if (batch.by === 'local' && batch.origin !== LORO_UNDO_ORIGIN) return;
      const title = meta.get(TITLE_KEY);
      if (typeof title === 'string') listener(title);
    });
  }
}

export const ILoroService: IServiceID<LoroService> = {
  __serviceId: 'LoroService',
};
