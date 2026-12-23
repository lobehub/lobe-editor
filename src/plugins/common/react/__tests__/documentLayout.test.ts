import { describe, expect, it } from 'vitest';

import {
  ARTICLE_LAYOUT_QUERIES,
  DOCUMENT_ARTICLE_MIN_WIDTH,
  DOCUMENT_PHONE_MAX_WIDTH,
  getDocumentLayoutCss,
  getDocumentTypographyCss,
} from '../documentLayout';

describe('document layout mapping', () => {
  it('uses article from a 720px container or on a phone-width viewport', () => {
    expect(DOCUMENT_ARTICLE_MIN_WIDTH).toBe(720);
    expect(DOCUMENT_PHONE_MAX_WIDTH).toBe(640);
    expect(ARTICLE_LAYOUT_QUERIES).toEqual([
      '@container lobe-editor-document (min-width: 720px)',
      '@media (max-width: 640px)',
    ]);
  });

  it('gives each layout its own body size and heading scale', () => {
    const article = getDocumentLayoutCss('article');
    const panel = getDocumentLayoutCss('panel');

    expect(article).toContain('--lobe-markdown-font-size: var(--common-font-size, 16px);');
    expect(article).toContain('--lobe-markdown-paragraph-gap: 1.25em;');
    expect(article).toMatch(/h1[^{]* {[^}]*font-size: 1\.875em;/);
    expect(panel).toContain('--lobe-markdown-font-size: var(--common-font-size, 14px);');
    expect(panel).toMatch(/h1[^{]* {[^}]*font-size: 1\.7143em;/);
    for (const css of [article, panel]) {
      expect(css).toContain('--lobe-markdown-line-height: var(--common-line-height, 1.75);');
    }
  });

  it('starts from panel and layers article under the container and phone queries', () => {
    const css = getDocumentTypographyCss();
    const article = getDocumentLayoutCss('article');
    const panel = getDocumentLayoutCss('panel');

    expect(css.startsWith(panel)).toBe(true);
    for (const query of ARTICLE_LAYOUT_QUERIES) {
      const block = `${query} {\n${article}\n}`;
      expect(css).toContain(block);
      expect(css.indexOf(block)).toBeGreaterThan(panel.length - 1);
    }
  });
});
