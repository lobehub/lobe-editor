import { EphemeralStore, type Value } from 'loro-crdt';

import type { LoroPosition } from './utils/positions';

/** One peer's presence, the same fields @lexical/yjs keeps in its awareness state. */
export interface LoroUserState {
  anchorPos: LoroPosition | null;
  awarenessData: Record<string, unknown>;
  color: string;
  focusPos: LoroPosition | null;
  focusing: boolean;
  name: string;
  [key: string]: unknown;
}

type Listener = () => void;

/** How long a peer's presence lives without a renewal (the EphemeralStore timeout). */
export const LORO_AWARENESS_TIMEOUT_MS = 30_000;

/**
 * Presence over a Loro EphemeralStore, with the Yjs awareness surface (`getLocalState`,
 * `setLocalState`, `getStates`, `on('update')`) so presence code is shared between
 * both plugins. Each peer writes one key: its client id (the doc's peer id).
 */
export class LoroAwareness {
  readonly store: EphemeralStore<Record<string, Value>>;
  private lastWriteAt = 0;
  private listeners = new Set<Listener>();
  private pending: { state: LoroUserState | null } | null = null;
  private pendingTimer: ReturnType<typeof setTimeout> | undefined;
  private unsubscribe: () => void;

  constructor(
    readonly clientId: string,
    readonly timeoutMs: number = LORO_AWARENESS_TIMEOUT_MS,
  ) {
    this.store = new EphemeralStore(timeoutMs);
    this.unsubscribe = this.store.subscribe(() => this.emit());
  }

  /** Apply a remote EphemeralStore update. */
  apply(update: Uint8Array): void {
    this.store.apply(update);
  }

  destroy(): void {
    this.flush();
    this.unsubscribe();
    this.listeners.clear();
    this.store.destroy();
  }

  /** Every live state, for a peer joining late. */
  encodeAll(): Uint8Array {
    return this.store.encodeAll();
  }

  /** Write a state held back by {@link setLocalState} now (before the transport closes). */
  flush(): void {
    if (!this.pending) return;
    clearTimeout(this.pendingTimer);
    this.pendingTimer = undefined;
    const { state } = this.pending;
    this.pending = null;
    // Peers keep the newer write by millisecond; wait out the current one (under 1ms).
    while (Date.now() <= this.lastWriteAt) {
      /* spin */
    }
    this.write(state);
  }

  getLocalState(): LoroUserState | null {
    if (this.pending) return this.pending.state;
    return (this.store.get(this.clientId) as LoroUserState | undefined) ?? null;
  }

  getStates(): Map<string, LoroUserState> {
    return new Map(Object.entries(this.store.getAllStates() as Record<string, LoroUserState>));
  }

  off(_type: 'update', listener: Listener): void {
    this.listeners.delete(listener);
  }

  on(_type: 'update', listener: Listener): void {
    this.listeners.add(listener);
  }

  /** Re-send the local state so peers do not expire it. */
  renewLocal(): void {
    const local = this.getLocalState();
    if (local) this.setLocalState(local);
  }

  /**
   * EphemeralStore resolves writes by millisecond timestamp, so a peer drops a second
   * write made in the same millisecond as the first. Such a write is held back until the
   * next millisecond; the latest one wins.
   */
  setLocalState(state: LoroUserState | null): void {
    if (Date.now() > this.lastWriteAt && !this.pending) {
      this.write(state);
      return;
    }
    this.pending = { state };
    this.pendingTimer ??= setTimeout(() => {
      this.pendingTimer = undefined;
      this.flush();
    }, 1);
    this.emit();
  }

  setLocalStateField(field: string, value: unknown): void {
    const local = this.getLocalState();
    if (!local) return;
    this.setLocalState({ ...local, [field]: value });
  }

  /** Local changes as EphemeralStore updates, for the provider to send. */
  subscribeLocalUpdates(listener: (update: Uint8Array) => void): () => void {
    return this.store.subscribeLocalUpdates(listener);
  }

  private write(state: LoroUserState | null) {
    if (state) this.store.set(this.clientId, state as unknown as Value);
    else if (this.store.get(this.clientId) !== undefined) this.store.delete(this.clientId);
    // Read after the write: the store's own timestamp is no later than this.
    this.lastWriteAt = Date.now();
  }

  private emit() {
    this.listeners.forEach((listener) => listener());
  }
}
