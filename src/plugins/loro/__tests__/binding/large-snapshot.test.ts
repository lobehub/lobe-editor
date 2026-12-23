import { describe, expect, it } from 'vitest';

import { createPeer, parseMarkdown, rootJSON } from '../helpers';

const SECTIONS = Number(process.env.LARGE_SECTIONS ?? 150);
const ITEMS = 12;

// A long report: sections of a heading and a list whose items mix code, bold and links,
// about 20k Loro tree nodes in all — the size where reading node data with
// LoroMap.toJSON() went from microseconds to tens of milliseconds a call.
function longReport(): string {
  const sections: string[] = [];
  for (let s = 0; s < SECTIONS; s++) {
    const items: string[] = [];
    for (let i = 0; i < ITEMS; i++)
      items.push(
        `- Item ${s}.${i}: \`route/${s}/${i}.ts\` calls \`handler()\` ` +
          `without a check, **severity high**, see [advisory ${i}](https://example.test/${s}/${i}) ` +
          `and \`fix-${i}\` in **canary**.`,
      );
    sections.push(`### Section ${s}\n\n${items.join('\n')}`);
  }
  return sections.join('\n\n');
}

describe('large snapshots', () => {
  it('binds a 20k-node snapshot in seconds', () => {
    const state = parseMarkdown(longReport());
    const a = createPeer(1);
    a.editor.setEditorState(a.editor.parseEditorState(state as never), { tag: 'test' } as never);
    a.editor.update(() => {}, { discrete: true });
    a.doc.commit();
    const tree = a.doc.getTree('lexical');
    expect(tree.getNodes().length).toBeGreaterThan(SECTIONS * ITEMS * 10);

    const started = performance.now();
    const b = createPeer(2, a);
    const elapsed = performance.now() - started;

    expect(rootJSON(b)).toEqual(rootJSON(a));
    expect(elapsed).toBeLessThan(10_000);
  }, 120_000);
});
