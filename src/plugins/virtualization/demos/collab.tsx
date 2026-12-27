import { ReactEditor, ReactVirtualizedPlainText } from '@lobehub/editor';
import { type LoroProvider, type LoroProviderEvent } from '@lobehub/editor/loro';
import { ReactLoroPlugin } from '@lobehub/editor/loro/react';
import { useEditor } from '@lobehub/editor/react';
import { Block, Flexbox, Text } from '@lobehub/ui';
import { LoroDoc } from 'loro-crdt';
import { type FC, useMemo, useRef } from 'react';

import { buildHeavyDocument } from './heavy-document';
import { HeavyPlugins } from './heavy-plugins';

type Listener = (...args: any[]) => void;

/** Stands in for the room: keeps the shared doc and relays updates between editors. */
class InMemoryRoom {
  readonly doc = new LoroDoc();
  readonly members = new Set<InMemoryProvider>();
  join(doc: LoroDoc) {
    return new InMemoryProvider(this, doc);
  }
}

class InMemoryProvider implements LoroProvider {
  private listeners = new Map<LoroProviderEvent, Set<Listener>>();
  constructor(
    private readonly room: InMemoryRoom,
    private readonly doc: LoroDoc,
  ) {}
  connect() {
    this.room.members.add(this);
    this.emit('status', { status: 'connected' });
    this.emit('update', this.room.doc.export({ from: this.doc.oplogVersion(), mode: 'update' }));
    this.emit('sync', true);
  }
  disconnect() {
    this.room.members.delete(this);
    this.emit('status', { status: 'disconnected' });
  }
  off(type: LoroProviderEvent, listener: Listener) {
    this.listeners.get(type)?.delete(listener);
  }
  on(type: LoroProviderEvent, listener: Listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  sendAwareness(update: Uint8Array) {
    for (const member of this.room.members) if (member !== this) member.emit('awareness', update);
  }
  sendUpdate(update: Uint8Array) {
    this.room.doc.import(update);
    for (const member of this.room.members) if (member !== this) member.emit('update', update);
  }
  private emit(type: LoroProviderEvent, ...args: unknown[]) {
    this.listeners.get(type)?.forEach((listener) => listener(...args));
  }
}

const Member: FC<{ color: string; content: unknown; name: string; room: InMemoryRoom }> = ({
  color,
  content,
  name,
  room,
}) => {
  const editor = useEditor();
  const scrollRef = useRef<HTMLDivElement>(null);
  const doc = useMemo(() => new LoroDoc(), []);
  return (
    <Block style={{ flex: 1, minWidth: 0 }} variant={'outlined'}>
      <Flexbox gap={8} style={{ padding: 12 }}>
        <Text strong>{name}</Text>
        <div
          data-testid={`collab-scroll-${name}`}
          ref={scrollRef}
          style={{ height: 600, overflowY: 'auto', padding: '0 8px 0 32px', position: 'relative' }}
        >
          <ReactEditor editor={editor}>
            <HeavyPlugins />
            <ReactVirtualizedPlainText content={content} editable scrollContainer={scrollRef} />
            <ReactLoroPlugin
              cursorColor={color}
              doc={doc}
              id="virtual-collab-demo"
              providerFactory={(_id: string, loroDoc: LoroDoc) => room.join(loroDoc)}
              username={name}
            />
          </ReactEditor>
        </div>
      </Flexbox>
    </Block>
  );
};

/** Two virtualized, editable editors on one 2000-block Loro document. */
export default () => {
  const room = useMemo(() => new InMemoryRoom(), []);
  const content = useMemo(() => buildHeavyDocument(2000), []);
  return (
    <Flexbox gap={12} horizontal style={{ boxSizing: 'border-box', padding: 16, width: '100%' }}>
      <Member color={'#1677ff'} content={content} name={'Ada'} room={room} />
      <Member color={'#00a870'} content={content} name={'Bob'} room={room} />
    </Flexbox>
  );
};
