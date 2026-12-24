import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  comparableOutput,
  type CorpusMode,
  type CorpusProfile,
  applyPatch,
  diffPaths,
  loadStoredDocument,
  type PatchOp,
  withoutAddedDefaults,
} from './stored-document-corpus/harness';

/**
 * Stored-document regression corpus.
 *
 * Every fixture is a document as it is stored (`documents.editor_data`, history rows, message
 * editor data, review diffs). Loading it must not rewrite it: the exported JSON must equal the
 * stored input, or the result Lexical 0.46 produced when the fixture was recorded
 * (`expected["<profile>/<mode>"]`), which only differs from the input by the normalisations below.
 *
 * Sources (`source` in each fixture): local development database rows, lobe-editor demo documents,
 * lobe-chat editor-runtime fixtures, lobe-chat docs imported through the 0.46 Markdown reader
 * (with and without pending LiteXML review diffs), and hand-built shapes earlier versions stored.
 * Text is scrambled to same-length placeholders; structure, types and attributes are kept.
 * Signed or local asset URLs are replaced with example.com placeholders.
 *
 * Intended normalisations (each fixture lists the ones it exercises in `normalisations`):
 * - cursor-padding: a zero-width cursor node is added next to inline decorators, and at the start
 *   of inline code that has none; adjacent cursors inside inline code are cut to one (the first
 *   stored one keeps its id).
 * - code-format-to-codeInline: a text node with the code format becomes a codeInline element.
 * - inline-under-root-wrapped: an inline node stored directly under the root is wrapped in a
 *   paragraph.
 * - legacy-table-cell-diff: a review diff stored inside a table row is migrated to
 *   table-cell-diff cells (the change id is derived from a node key, so it is masked).
 * - code-rehighlight: code-highlight tokens are re-tokenised with the current theme.
 * - legacy-id-to-node-state: a legacy `id` field is copied into `$.properties.nodeId`.
 * - keepId-flag-dropped: the top-level `keepId` load option is not exported.
 * - trailing-paragraph: an empty paragraph is appended after a trailing block decorator or table.
 * - listitem-fields: list item fields that do not apply to the list type are dropped.
 * - default-fields: node fields are filled with their defaults or dropped when unknown.
 * Node ids the load mints for nodes stored without one are ignored; stored ids must survive.
 */

interface CorpusFixture {
  /** `"<profile>/<mode>"` → index into `patches`; absent combinations load unchanged. */
  expected?: Record<string, number>;
  id: string;
  input: { root: unknown };
  normalisations?: string[];
  /** Patches on `input` that give what Lexical 0.46 exported. */
  patches?: PatchOp[][];
  profiles: CorpusProfile[];
  source: string;
}

const KNOWN_NORMALISATIONS = new Set([
  'code-format-to-codeInline',
  'code-rehighlight',
  'cursor-padding',
  'default-fields',
  'inline-under-root-wrapped',
  'keepId-flag-dropped',
  'legacy-id-to-node-state',
  'legacy-table-cell-diff',
  'listitem-fields',
  'trailing-paragraph',
]);

const MODES: CorpusMode[] = ['dom', 'headless'];

const FIXTURE_DIR = path.join(__dirname, 'stored-document-corpus/fixtures');
const fixtures: CorpusFixture[] = fs
  .readdirSync(FIXTURE_DIR)
  .filter((name) => name.endsWith('.json'))
  .sort()
  .map((name) => JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, name), 'utf8')));

const cases = fixtures.flatMap((fixture) =>
  fixture.profiles.flatMap((profile) => MODES.map((mode) => ({ fixture, mode, profile }))),
);

describe('stored document corpus', () => {
  it('covers enough real-shaped documents', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(50);
    const json = JSON.stringify(fixtures.map((fixture) => fixture.input));
    for (const type of [
      'table',
      'list',
      'code',
      'diff',
      'table-cell-diff',
      'codeInline',
      'quote',
    ]) {
      expect(json, `no fixture contains a ${type} node`).toContain(`"type":"${type}"`);
    }
  });

  it('documents every normalisation a fixture expects', () => {
    for (const fixture of fixtures) {
      if (!fixture.expected) continue;
      expect(fixture.normalisations?.length, fixture.id).toBeGreaterThan(0);
      for (const name of fixture.normalisations!) expect(KNOWN_NORMALISATIONS).toContain(name);
    }
  });

  it.each(cases)(
    '$fixture.id loads unchanged ($profile, $mode)',
    async ({ fixture, mode, profile }) => {
      const { errors, output } = await loadStoredDocument(fixture.input, profile, mode);
      expect(errors).toEqual([]);
      const patchIndex = fixture.expected?.[`${profile}/${mode}`];
      const expected = comparableOutput(
        patchIndex === undefined
          ? fixture.input
          : applyPatch(fixture.input, fixture.patches![patchIndex]),
        fixture.input,
      );
      const actual = withoutAddedDefaults(comparableOutput(output, fixture.input), expected);
      expect(diffPaths(expected, actual)).toEqual([]);
      expect(actual).toEqual(expected);
    },
  );
});
