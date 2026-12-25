import { genServiceId } from '@/editor-kernel';
import type { IServiceID } from '@/types';

import type { FootnoteState } from '../utils';

export interface FootnoteSnapshot {
  definitions: Record<string, string>;
  numbers: Record<string, number>;
}

export interface IFootnoteService {
  /**
   * Take numbers and definitions from another editor's service instead of this editor's content:
   * an editor holding part of a document (a virtualized island) shows the document's numbering.
   */
  follow?(source: IFootnoteService): () => void;
  getSnapshot(): FootnoteSnapshot;
  subscribe(listener: () => void): () => void;
}

export const IFootnoteService: IServiceID<IFootnoteService> =
  genServiceId<IFootnoteService>('FootnoteService');

const EMPTY_SNAPSHOT: FootnoteSnapshot = { definitions: {}, numbers: {} };

export class FootnoteService implements IFootnoteService {
  private snapshot: FootnoteSnapshot = EMPTY_SNAPSHOT;
  private signature = '';
  private listeners = new Set<() => void>();
  private source: IFootnoteService | null = null;

  /** Whether the snapshot comes from another editor's service (see `follow`). */
  get following(): boolean {
    return this.source !== null;
  }

  getSnapshot = (): FootnoteSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  follow(source: IFootnoteService): () => void {
    this.source = source;
    const sync = () => {
      if (this.source !== source) return;
      this.publish(source.getSnapshot(), JSON.stringify(source.getSnapshot()));
    };
    const stop = source.subscribe(sync);
    sync();
    return () => {
      stop();
      if (this.source === source) this.source = null;
    };
  }

  update(state: FootnoteState): void {
    if (this.source) return;
    const snapshot: FootnoteSnapshot = {
      definitions: Object.fromEntries(
        Array.from(state.definitions, ([identifier, { text }]) => [identifier, text]),
      ),
      numbers: Object.fromEntries(state.numbers),
    };
    this.publish(snapshot, JSON.stringify(snapshot));
  }

  private publish(snapshot: FootnoteSnapshot, signature: string) {
    if (signature === this.signature) return;
    this.signature = signature;
    this.snapshot = snapshot;
    this.listeners.forEach((listener) => listener());
  }
}
