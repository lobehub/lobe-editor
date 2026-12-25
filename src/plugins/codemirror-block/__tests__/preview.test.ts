import { describe, expect, it } from 'vitest';

import { opensOnPreview } from '../react/preview';

describe('opensOnPreview', () => {
  it('opens a Mermaid block with a diagram on the preview', () => {
    expect(opensOnPreview('mermaid', 'flowchart LR\n  A --> B')).toBe(true);
  });

  it('opens an empty Mermaid block on the code', () => {
    expect(opensOnPreview('mermaid', '  \n')).toBe(false);
  });

  it('opens other languages on the code', () => {
    expect(opensOnPreview('ts', 'const a = 1;')).toBe(false);
    expect(opensOnPreview(undefined, 'x')).toBe(false);
  });
});
