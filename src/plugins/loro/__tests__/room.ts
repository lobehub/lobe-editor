import { LoroDoc } from 'loro-crdt';

import type { LoroProvider, LoroProviderEvent } from '../plugin/types';

type Listener = (...args: any[]) => void;

/**
 * An in-memory room: it keeps the authoritative LoroDoc (as the gateway room DO does)
 * and relays updates and awareness between connected providers synchronously.
 */
export class MemoryRoom {
  readonly doc = new LoroDoc();
  readonly providers = new Set<MemoryProvider>();

  constructor() {
    this.doc.setPeerId(999);
  }

  provider(doc: LoroDoc): MemoryProvider {
    return new MemoryProvider(this, doc);
  }
}

export class MemoryProvider implements LoroProvider {
  connected = false;
  sent: Uint8Array[] = [];
  private listeners = new Map<LoroProviderEvent, Set<Listener>>();

  constructor(
    private readonly room: MemoryRoom,
    private readonly doc: LoroDoc,
  ) {}

  connect(): void {
    if (this.connected) return;
    this.connected = true;
    this.room.providers.add(this);
    this.emit('status', { status: 'connected' });
    // The room answers a subscribe with what this doc is missing.
    const update = this.room.doc.export({ from: this.doc.oplogVersion(), mode: 'update' });
    this.emit('update', update);
    // Edits made while offline go up once the room knows this peer again.
    const offline = this.doc.export({ from: this.room.doc.oplogVersion(), mode: 'update' });
    this.emit('sync', true);
    this.sendUpdate(offline);
  }

  disconnect(): void {
    if (!this.connected) return;
    this.connected = false;
    this.room.providers.delete(this);
    this.emit('status', { status: 'disconnected' });
  }

  emit(type: LoroProviderEvent, ...args: unknown[]) {
    this.listeners.get(type)?.forEach((listener) => listener(...args));
  }

  off(type: LoroProviderEvent, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  on(type: LoroProviderEvent, listener: Listener): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  sendAwareness(update: Uint8Array): void {
    if (!this.connected) return;
    for (const peer of this.room.providers) if (peer !== this) peer.emit('awareness', update);
  }

  sendUpdate(update: Uint8Array): void {
    this.sent.push(update);
    if (!this.connected) return;
    this.room.doc.import(update);
    for (const peer of this.room.providers) if (peer !== this) peer.emit('update', update);
  }
}
