import { ReactCodemirrorPlugin, ReactListPlugin, ReactTablePlugin } from '@lobehub/editor';
import { Block, Flexbox, Text } from '@lobehub/ui';
import { Editor, useEditor } from '@lobehub/editor/react';
import { type LoroProvider, type LoroProviderEvent } from '@lobehub/editor/loro';
import { ReactLoroPlugin } from '@lobehub/editor/loro/react';
import { LoroDoc } from 'loro-crdt';
import { type FC, useMemo } from 'react';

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

const CONTENT = [
  '# Loro collaboration',
  'Two editors, one Loro document. Type in either one: the other follows, and its caret shows here.',
  '- Lists, tables and code blocks merge per block',
  '- Undo only undoes your own edits',
  '| Block | Merges |\n| --- | --- |\n| Paragraph | per character |\n| Code | whole block |',
  '```ts\nconst room = new LoroDoc();\n```',
].join('\n\n');

const Member: FC<{ color: string; name: string; room: InMemoryRoom }> = ({ color, name, room }) => {
  const editor = useEditor();
  const plugins = useMemo(
    () => [
      ReactListPlugin,
      ReactTablePlugin,
      ReactCodemirrorPlugin,
      Editor.withProps(ReactLoroPlugin, {
        cursorColor: color,
        doc: new LoroDoc(),
        id: 'loro-demo',
        providerFactory: (_id: string, doc: LoroDoc) => room.join(doc),
        username: name,
      }),
    ],
    [color, name, room],
  );
  return (
    <Block style={{ flex: 1, minWidth: 0 }} variant={'outlined'}>
      <Flexbox gap={8} style={{ padding: 12, position: 'relative' }}>
        <Text strong>{name}</Text>
        <Editor content={CONTENT} editor={editor} plugins={plugins} type={'markdown'} />
      </Flexbox>
    </Block>
  );
};

export default () => {
  const room = useMemo(() => new InMemoryRoom(), []);
  return (
    <Flexbox gap={12} horizontal style={{ boxSizing: 'border-box', padding: 16, width: '100%' }}>
      <Member color={'#1677ff'} name={'Ada'} room={room} />
      <Member color={'#00a870'} name={'Bob'} room={room} />
    </Flexbox>
  );
};
