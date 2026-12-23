import { describe, expect, it } from 'vitest';

import { collapsedMargin, estimateHeight, HeightIndex, occupiedHeight } from '../core/layout';

describe('virtual document spacing', () => {
  it('collapses adjacent block margins instead of adding both', () => {
    expect(occupiedHeight({ bottom: 20, height: 57, top: 0 }, { top: 35.2 })).toBe(92.2);
    expect(occupiedHeight({ bottom: 18, height: 38, top: 0 }, { top: 0 })).toBe(56);
  });

  it('keeps negative margins and native grouped-block gaps', () => {
    expect(collapsedMargin(20, -8)).toBe(12);
    expect(collapsedMargin(-20, -8)).toBe(-20);
    expect(occupiedHeight({ bottom: 6, height: 96, top: 0 }, { top: 20 })).toBe(116);
    expect(occupiedHeight({ bottom: 6, gap: 28, height: 96, top: 0 }, { top: 20 })).toBe(124);
  });
});

describe('HeightIndex', () => {
  it('sums offsets, finds the row under an offset and follows updates', () => {
    const index = new HeightIndex([10, 20, 30, 40]);
    expect(index.total).toBe(100);
    expect([0, 1, 2, 3, 4].map((i) => index.offset(i))).toEqual([0, 10, 30, 60, 100]);
    expect(index.find(0)).toBe(0);
    expect(index.find(9.9)).toBe(0);
    expect(index.find(10)).toBe(1);
    expect(index.find(59)).toBe(2);
    expect(index.find(1000)).toBe(3);
    index.update(1, 50);
    expect(index.total).toBe(130);
    expect(index.offset(2)).toBe(60);
    expect(index.find(59)).toBe(1);
  });

  it('stays fast over a 2000-row document', () => {
    const index = new HeightIndex(Array.from({ length: 2000 }, () => 40));
    expect(index.find(40 * 1500 + 1)).toBe(1500);
    expect(index.offset(2000)).toBe(80_000);
  });
});

describe('estimateHeight', () => {
  it('gives every lobe-editor block type a positive, finite estimate', () => {
    const blocks = [
      { children: [{ text: 'Hello world', type: 'text' }], type: 'paragraph' },
      { children: [{ text: 'Title', type: 'text' }], tag: 'h1', type: 'heading' },
      { children: [], type: 'list' },
      { code: 'a\nb\nc', type: 'code' },
      { height: 300, type: 'image', width: 600 },
      { type: 'horizontalrule' },
      {
        children: [{ children: [{ children: [], type: 'tablecell' }], type: 'tablerow' }],
        type: 'table',
      },
      { type: 'unknown-decorator' },
    ];
    for (const block of blocks) {
      const height = estimateHeight(block as never, 720);
      expect(Number.isFinite(height)).toBe(true);
      expect(height).toBeGreaterThan(0);
    }
  });

  it('grows a paragraph with its text and shrinks it with a wider column', () => {
    const short = { children: [{ text: 'a', type: 'text' }], type: 'paragraph' };
    const long = { children: [{ text: 'a'.repeat(2000), type: 'text' }], type: 'paragraph' };
    expect(estimateHeight(long as never, 720)).toBeGreaterThan(estimateHeight(short as never, 720));
    expect(estimateHeight(long as never, 1440)).toBeLessThan(estimateHeight(long as never, 720));
  });
});
