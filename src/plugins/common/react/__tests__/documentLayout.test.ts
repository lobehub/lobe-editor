import { describe, expect, it } from 'vitest';

import {
  ARTICLE_LAYOUT_QUERIES,
  DOCUMENT_ARTICLE_MIN_WIDTH,
  DOCUMENT_PHONE_MAX_WIDTH,
  getDocumentLayoutCss,
  getDocumentTypographyCss,
} from '../documentLayout';

describe('document layout mapping', () => {
  it('uses article from a 560px container or on a phone-width viewport', () => {
    expect(DOCUMENT_ARTICLE_MIN_WIDTH).toBe(560);
    expect(DOCUMENT_PHONE_MAX_WIDTH).toBe(640);
    expect(ARTICLE_LAYOUT_QUERIES).toEqual([
      '@container lobe-editor-document (min-width: 560px)',
      '@media (max-width: 640px)',
    ]);
  });

  it('gives each layout its own body size and heading scale', () => {
    const article = getDocumentLayoutCss('article');
    const panel = getDocumentLayoutCss('panel');

    expect(article).toContain('--lobe-markdown-font-size: var(--common-font-size, 14px);');
    expect(article).toContain('--lobe-markdown-paragraph-gap: 16px;');
    expect(article).toMatch(/h1[^{]* {[^}]*margin-block: 36px 12px;[^}]*font-size: 24px;/);
    expect(article).toMatch(/h2[^{]* {[^}]*margin-block: 36px 10px;[^}]*font-size: 20px;/);
    expect(article).toMatch(/h3[^{]* {[^}]*margin-block: 24px 6px;[^}]*font-size: 17px;/);
    expect(panel).toContain('--lobe-markdown-font-size: var(--common-font-size, 14px);');
    expect(panel).toMatch(/h1[^{]* {[^}]*font-size: 1\.7143em;/);
    for (const css of [article, panel]) {
      expect(css).toContain('--lobe-markdown-line-height: var(--common-line-height, 1.75);');
    }
  });

  it('sets Chinese article text one step larger with more leading', () => {
    const article = getDocumentLayoutCss('article');

    expect(article).toMatch(
      /> \*:lang\(zh\) {[^}]*--lobe-markdown-font-size: var\(--common-font-size, 15px\);[^}]*--lobe-markdown-line-height: var\(--common-line-height, 1\.8\);/,
    );
    expect(getDocumentLayoutCss('panel')).not.toContain(':lang(zh)');
  });

  it('keeps headings at CJK-safe line heights and never smaller than the body', () => {
    for (const layout of ['article', 'panel'] as const) {
      const css = getDocumentLayoutCss(layout);
      const headings = [
        ...css.matchAll(/h(\d)[^{]* {[^}]*font-size: ([\d.]+)(em|px);[^}]*line-height: ([\d.]+);/g),
      ];
      expect(headings).toHaveLength(6);
      for (const [, , size, unit, lineHeight] of headings) {
        // A px heading clears the largest body it sits on (15px Chinese article text).
        expect(Number(size)).toBeGreaterThanOrEqual(unit === 'px' ? 15 : 1);
        expect(Number(lineHeight)).toBeGreaterThanOrEqual(1.35);
      }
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

  it('ends with a larger body on a phone: 16px, 17px for Chinese', () => {
    const css = getDocumentTypographyCss();
    const phone = css.slice(css.lastIndexOf('@media (max-width: 640px) {'));

    expect(phone).toMatch(/> \* {[^}]*var\(--common-font-size, 16px\)/);
    expect(phone).toMatch(/> \*:lang\(zh\) {[^}]*var\(--common-font-size, 17px\)/);
  });
});
