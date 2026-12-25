import { describe, expect, it } from 'vitest';

import { shouldVirtualize, VIRTUAL_MIN_BLOCKS, VIRTUAL_MIN_NODES } from '../utils/threshold';
import { documentJson } from './fixtures';

describe('shouldVirtualize', () => {
  it('uses the ryugi thresholds: 150 top-level blocks or 5000 nodes', () => {
    expect(VIRTUAL_MIN_BLOCKS).toBe(150);
    expect(VIRTUAL_MIN_NODES).toBe(5000);
  });

  it('turns on from 150 top-level blocks', () => {
    expect(shouldVirtualize(documentJson(149) as never)).toBe(false);
    expect(shouldVirtualize(documentJson(150) as never)).toBe(true);
    expect(shouldVirtualize(JSON.stringify(documentJson(2000)))).toBe(true);
  });

  it('turns on for a few blocks holding 5000 nodes', () => {
    const big = documentJson(2);
    big.root.children[0].children = Array.from({ length: 5000 }, () => ({
      detail: 0,
      format: 0,
      mode: 'normal',
      style: '',
      text: 'x',
      type: 'text',
      version: 1,
    })) as never;
    expect(shouldVirtualize(big as never)).toBe(true);
    big.root.children[0].children.length = 4990;
    // 2 paragraphs + 4990 + 1 text nodes
    expect(shouldVirtualize(big as never)).toBe(false);
  });

  it('is false for empty, missing or malformed input', () => {
    expect(shouldVirtualize(null)).toBe(false);
    expect(shouldVirtualize('')).toBe(false);
    expect(shouldVirtualize('{not json')).toBe(false);
    expect(shouldVirtualize(documentJson(0) as never)).toBe(false);
  });
});
