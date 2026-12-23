import { describe, expect, it } from 'vitest';

import { createPeer, parseMarkdown, rootJSON } from '../helpers';

// The lobe-editor counterpart of haklex's LiteXML fixture: one of every block and
// inline the default headless editor reads from Markdown.
const FIXTURE = [
  '## Title',
  'normal **bold** *italic* [link](https://x.test) `inline` ~~strike~~',
  '> quoted',
  '- A\n- B\n  - nested',
  '1. one\n2. two',
  '- [ ] todo\n- [x] done',
  '```ts\nconst x = 1\n```',
  '---',
  '![Photo](/a.jpg)',
  '| a | b |\n| --- | --- |\n| 1 | 2 |',
  '$$\nE=mc^2\n$$',
  'inline math $a^2$ here',
  '> [!WARNING]\n> Be careful',
  'a footnote[^1]\n\n[^1]: Note one',
  '```mermaid\ngraph LR\n```',
].join('\n\n');

function collectTypes(node: unknown, out: Set<string>): Set<string> {
  const record = node as { children?: unknown[]; type: string };
  out.add(record.type);
  for (const child of record.children ?? []) collectTypes(child, out);
  return out;
}

describe('generic node mapping', () => {
  it('round-trips every lobe-editor node in the fixture through Loro', () => {
    const state = parseMarkdown(FIXTURE);
    const a = createPeer(1);
    a.editor.setEditorState(a.editor.parseEditorState(state as never), { tag: 'test' } as never);
    a.editor.update(() => {}, { discrete: true });
    const types = collectTypes(rootJSON(a), new Set());
    expect(types.size).toBeGreaterThan(15);
    const b = createPeer(2, a);
    expect(rootJSON(b)).toEqual(rootJSON(a));
  });
});
