import { describe, expect, it } from 'vitest';

import { opensOnPreview, showsPreview } from '../react/preview';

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

describe('showsPreview', () => {
  it('shows the diagram of a Mermaid block in preview', () => {
    expect(showsPreview(true, 'mermaid', 'flowchart LR\n  A --> B')).toBe(true);
  });

  it('keeps an empty Mermaid block on the code, even in preview', () => {
    // A new block, or one whose code was cleared: an empty preview would hide the editor.
    expect(showsPreview(true, 'mermaid', '')).toBe(false);
    expect(showsPreview(true, 'mermaid', ' \n ')).toBe(false);
  });

  it('shows the code when preview is off or the language is not Mermaid', () => {
    expect(showsPreview(false, 'mermaid', 'flowchart LR')).toBe(false);
    expect(showsPreview(true, 'ts', 'const a = 1;')).toBe(false);
  });
});
