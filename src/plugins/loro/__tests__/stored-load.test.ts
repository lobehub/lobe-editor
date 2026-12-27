import fs from 'node:fs';
import path from 'node:path';

import type { SerializedEditorState } from 'lexical';
import { LoroDoc } from 'loro-crdt';
import { describe, expect, it } from 'vitest';

import {
  comparableOutput,
  type CorpusProfile,
  diffPaths,
  loadStoredDocument,
  pluginsForProfile,
  withoutAddedDefaults,
} from '@/__tests__/stored-document-corpus/harness';
import Editor, { moment } from '@/editor-kernel';
import type { IEditor } from '@/types';

import { LoroPlugin, type LoroPluginOptions } from '../plugin';
import { member } from './members';
import { MemoryRoom } from './room';

// A stored document enters a room as stored: seeding the room, and every reader pulling it,
// apply it the way setDocument loads it (no transforms), and nobody writes a normalisation of
// it back.

interface CorpusFixture {
  id: string;
  input: { root: unknown };
  profiles: CorpusProfile[];
}

const FIXTURE_DIR = path.join(__dirname, '../../../__tests__/stored-document-corpus/fixtures');
const fixture = (id: string): CorpusFixture =>
  JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, `${id}.json`), 'utf8'));
const fixtures: CorpusFixture[] = fs
  .readdirSync(FIXTURE_DIR)
  .filter((name) => name.endsWith('.json'))
  .sort()
  .map((name) => JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, name), 'utf8')));

const settle = async () => {
  await moment();
  await moment();
};

/** A headless kernel with the profile's plugins and a LoroPlugin on `doc`. */
function loroEditor(
  doc: LoroDoc,
  profile: CorpusProfile = 'codemirror',
  options: Partial<LoroPluginOptions> = {},
): IEditor {
  const kernel = Editor.createEditor();
  kernel.registerPlugins([
    ...pluginsForProfile(profile),
    [LoroPlugin, { doc, id: 'page', undo: false, ...options }],
  ] as never);
  kernel.initHeadlessEditor();
  return kernel;
}

const json = (kernel: IEditor) =>
  JSON.parse(JSON.stringify(kernel.getDocument('json'))) as SerializedEditorState;

const countType = (node: any, type: string): number =>
  (node?.type === type ? 1 : 0) +
  ((node?.children as unknown[] | undefined) ?? []).reduce<number>(
    (sum, child) => sum + countType(child, type),
    0,
  );

/**
 * An element's `textFormat` / `textStyle` (the format typing into it starts with) is per
 * editor: Lexical re-derives it from the element's text, so the binding keeps it out of the
 * room (LOCAL_KEYS) and a reader holds its own. It is left out of the room round trip.
 */
function withoutCaretFormat<T>(value: T): T {
  if (Array.isArray(value)) return value.map((child) => withoutCaretFormat(child)) as T;
  if (!value || typeof value !== 'object') return value;
  const next: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === 'textFormat' || key === 'textStyle') continue;
    next[key] = withoutCaretFormat(child);
  }
  return next as T;
}

/** Paragraphs in the document a plain (Loro-free) stored load of `input` gives. */
async function storedParagraphs(input: unknown, profile: CorpusProfile = 'codemirror') {
  const { output } = await loadStoredDocument(input, profile, 'headless');
  return countType(output.root, 'paragraph');
}

/** Seeds an empty room from the stored document, the way a page that moves to Loro does. */
async function seedRoom(input: unknown, profile: CorpusProfile = 'codemirror') {
  const doc = new LoroDoc();
  doc.setPeerId(1);
  const seeder = loroEditor(doc, profile);
  seeder.setDocument('json', structuredClone(input), { keepId: true });
  await settle();
  doc.commit();
  return { doc, seeder };
}

/** A reader that opens the room: a fresh doc holding what the room holds. */
async function openRoom(room: LoroDoc, peerId: number, profile: CorpusProfile = 'codemirror') {
  const doc = LoroDoc.fromSnapshot(room.export({ mode: 'snapshot' }));
  doc.setPeerId(peerId);
  const base = doc.oplogVersion();
  const reader = loroEditor(doc, profile);
  await settle();
  doc.commit();
  return { doc, reader, wrote: doc.oplogVersion().compare(base) !== 0 };
}

describe('Loro stored-document load', () => {
  it('seeds an empty room from a stored document without normalising it', async () => {
    const { input } = fixture('shape-tablecell-inline-children');
    const { seeder } = await seedRoom(input);

    expect(countType(json(seeder).root, 'paragraph')).toBe(await storedParagraphs(input));
  });

  it('a reader shows a stored-shape room as stored and writes nothing back', async () => {
    const { input } = fixture('shape-tablecell-inline-children');
    const { doc: room } = await seedRoom(input);

    const { reader, wrote } = await openRoom(room, 2);

    expect(countType(json(reader).root, 'paragraph')).toBe(await storedParagraphs(input));
    expect(wrote).toBe(false);
  });

  it('a reader of markdown-md-01 shows the blocks the room holds', async () => {
    const { input } = fixture('markdown-md-01');
    const { doc: room, seeder } = await seedRoom(input);
    const { reader, wrote } = await openRoom(room, 2);

    const stored = await storedParagraphs(input);
    expect(countType(json(seeder).root, 'paragraph')).toBe(stored);
    expect(countType(json(reader).root, 'paragraph')).toBe(stored);
    expect(wrote).toBe(false);
  });

  it('two readers of a stored-shape room merge to what the room held', async () => {
    const { input } = fixture('shape-tablecell-inline-children');
    const { doc: seeded } = await seedRoom(input);
    const room = new MemoryRoom();
    room.doc.import(seeded.export({ mode: 'snapshot' }));
    const base = room.doc.oplogVersion();

    const a = member(room, 2, { undo: false });
    const b = member(room, 3, { undo: false });
    a.provider.connect();
    b.provider.connect();
    await settle();
    a.doc.commit();
    b.doc.commit();

    expect(room.doc.oplogVersion().compare(base)).toBe(0);
    const late = member(room, 4, { undo: false });
    late.provider.connect();
    await settle();
    const paragraphs = await storedParagraphs(input);
    for (const peer of [a, b, late])
      expect(countType(peer.json().root, 'paragraph')).toBe(paragraphs);
    expect(b.json()).toEqual(a.json());
    expect(late.json()).toEqual(a.json());
  });

  const cases = fixtures.flatMap((f) => f.profiles.map((profile) => ({ f, profile })));

  it.each(cases)(
    '$f.id survives a Loro seed, a reader pull and an export ($profile)',
    async ({ f, profile }) => {
      const plain = await loadStoredDocument(f.input, profile, 'headless');
      expect(plain.errors).toEqual([]);
      const reference = comparableOutput(plain.output, f.input);
      const comparable = (output: SerializedEditorState) =>
        withoutAddedDefaults(comparableOutput(output, f.input), reference);
      const roomForm = (output: SerializedEditorState) => withoutCaretFormat(comparable(output));

      const { doc: room, seeder } = await seedRoom(f.input, profile);
      const seeded = json(seeder);
      expect(diffPaths(reference, comparable(seeded))).toEqual([]);

      const { reader, wrote } = await openRoom(room, 2, profile);
      const pulled = json(reader);
      expect(diffPaths(withoutCaretFormat(reference), roomForm(pulled))).toEqual([]);
      expect(roomForm(pulled)).toEqual(roomForm(seeded));
      expect(wrote).toBe(false);
    },
  );
});
