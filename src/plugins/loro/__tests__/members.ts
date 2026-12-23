import type { LexicalEditor } from 'lexical';
import { LoroDoc } from 'loro-crdt';

import { createHeadlessEditor, type HeadlessEditor } from '@/headless';

import { LoroPlugin, type LoroPluginOptions } from '../plugin';
import { ILoroService, type LoroService } from '../service';
import type { MemoryProvider, MemoryRoom } from './room';

/** A headless editor in a MemoryRoom, as one collaborator. */
export interface Member {
  doc: LoroDoc;
  editor: LexicalEditor;
  headless: HeadlessEditor;
  json: () => any;
  markdown: () => string;
  provider: MemoryProvider;
  service: LoroService;
}

export function member(
  room: MemoryRoom,
  peerId: number,
  options: Partial<LoroPluginOptions> = {},
): Member {
  const doc = new LoroDoc();
  doc.setPeerId(peerId);
  let provider: MemoryProvider | undefined;
  const headless = createHeadlessEditor({
    additionalPlugins: [
      [
        LoroPlugin,
        {
          doc,
          id: 'page',
          providerFactory: (_id: string, shared: LoroDoc) => (provider = room.provider(shared)),
          undo: { mergeInterval: 0 },
          ...options,
        },
      ],
    ],
  });
  return {
    doc,
    editor: headless.kernel.getLexicalEditor()!,
    headless,
    json: () => headless.kernel.getDocument('json') as any,
    markdown: () => headless.export().markdown,
    provider: provider!,
    service: headless.kernel.requireService(ILoroService)!,
  };
}

export const write = (peer: Member, fn: () => void) => peer.editor.update(fn, { discrete: true });

let joiners = 0;

/** A member that joins now: what the room itself holds. */
export function joiner(room: MemoryRoom): Member {
  const late = member(room, 900 + joiners++);
  late.provider.connect();
  return late;
}
