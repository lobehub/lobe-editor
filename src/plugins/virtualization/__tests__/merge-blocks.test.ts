import { describe, expect, it } from 'vitest';

import { mergeBlocks, mergeText } from '../core/merge-blocks';
import { paragraphJson } from './fixtures';

describe('three-way merge of an island write-back', () => {
  it('keeps both edits to one string when they touch different characters', () => {
    expect(mergeText('Text 1', 'Text 1n', 'Remote Text 1')).toBe('Remote Text 1n');
    expect(mergeText('Text 1', 'XText 1', 'Text 1 tail')).toBe('XText 1 tail');
    expect(mergeText('abc', 'abc', 'abXc')).toBe('abXc');
    expect(mergeText('abc', 'aYbc', 'abc')).toBe('aYbc');
  });

  it("lets this side's characters win where both edited the same stretch", () => {
    expect(mergeText('hello world', 'hello there', 'hello wide world')).toBe('hello there');
  });

  it('merges text inside blocks and keeps the other side for blocks only it changed', () => {
    const base = [paragraphJson('a', 'One'), paragraphJson('b', 'Two')] as any;
    const local = [paragraphJson('a', 'One!'), paragraphJson('b', 'Two')] as any;
    const theirs = [paragraphJson('a', '>One'), paragraphJson('b', 'Two?')] as any;
    const merged = mergeBlocks(base, local, theirs) as any[];
    expect(merged.map((block) => block.children[0].text)).toEqual(['>One!', 'Two?']);
  });

  it('takes this side when both changed the structure of a block', () => {
    const base = [paragraphJson('a', ['x'])] as any;
    const local = [paragraphJson('a', ['x', 'y'])] as any;
    const theirs = [paragraphJson('a', ['x', 'z', 'w'])] as any;
    expect(mergeBlocks(base, local, theirs)).toEqual(local);
  });
});
