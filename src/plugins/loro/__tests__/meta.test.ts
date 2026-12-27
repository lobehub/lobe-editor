import { $getRoot, $isElementNode, $isTextNode, type LexicalNode, UNDO_COMMAND } from 'lexical';
import { describe, expect, it } from 'vitest';

import { joiner, member, write } from './members';
import { MemoryRoom } from './room';

function seeded(markdown: string) {
  const room = new MemoryRoom();
  const a = member(room, 1);
  a.headless.hydrateMarkdown(markdown);
  const b = member(room, 2);
  b.provider.connect();
  return { a, b, room };
}

const $firstText = () => {
  let node: LexicalNode | null = $getRoot().getFirstChild();
  while (node && $isElementNode(node)) node = node.getFirstChild();
  if (!$isTextNode(node)) throw new Error('no text');
  return node;
};

describe('Loro: the meta map and the editor undo', () => {
  it('does not undo a title change from the editor', () => {
    const { a, b, room } = seeded('body');
    a.service.setTitle('New title');
    write(a, () => $firstText().setTextContent('body edited'));
    a.editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(a.markdown()).toBe('body\n');
    expect(a.service.getTitle()).toBe('New title');
    expect(b.service.getTitle()).toBe('New title');
    expect(joiner(room).service.getTitle()).toBe('New title');
  });

  it('leaves a title change alone when it is the only change since the last edit', () => {
    const { a, b } = seeded('body');
    a.service.setTitle('New title');
    a.editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(a.service.getTitle()).toBe('New title');
    expect(b.service.getTitle()).toBe('New title');
    expect(a.markdown()).toBe('body\n');
  });

  it('reports a title that an undo changes to the local listener', () => {
    const { a } = seeded('body');
    const seen: string[] = [];
    a.service.subscribeTitle((title) => seen.push(title));
    // A meta write the app made itself, outside setTitle, is an ordinary undo step.
    a.service.getMeta()!.set('title', 'Raw');
    a.doc.commit();
    a.service.getMeta()!.set('title', 'Raw again');
    a.doc.commit();
    a.editor.dispatchCommand(UNDO_COMMAND, undefined);
    expect(a.service.getTitle()).toBe('Raw');
    expect(seen).toEqual(['Raw']);
  });
});
