import { OUTSIDE_NESTED_CHAT } from './documentScope';

/** Container name of a document-layout editor root. */
export const DOCUMENT_CONTAINER_NAME = 'lobe-editor-document';
/** Content width (px) from which a document editor uses the article layout. */
export const DOCUMENT_ARTICLE_MIN_WIDTH = 560;
/**
 * Viewport width (px) up to which a document editor uses the article layout
 * whatever its own width: on a phone the editor is the page, so it reads as an
 * article. A narrow side panel on a wider screen stays panel.
 */
export const DOCUMENT_PHONE_MAX_WIDTH = 640;

export type DocumentLayout = 'article' | 'panel';

/** Either query switches a document editor from panel to article. */
export const ARTICLE_LAYOUT_QUERIES = [
  `@container ${DOCUMENT_CONTAINER_NAME} (min-width: ${DOCUMENT_ARTICLE_MIN_WIDTH}px)`,
  `@media (max-width: ${DOCUMENT_PHONE_MAX_WIDTH}px)`,
] as const;

interface HeadingScale {
  fontSize: string;
  lineHeight: number;
  /** Space above, as a multiple of the body font size */
  marginTop: number;
  /** Space below, in the heading's own em */
  marginBottom: string;
}

interface LayoutValues {
  /** Body font size in px, unless the host sets --common-font-size */
  fontSize: number;
  headings: [HeadingScale, HeadingScale, HeadingScale, HeadingScale, HeadingScale, HeadingScale];
  paragraphGap: string;
}

// article: haklex (16px body, 30 / 24 / 20 / 18px). panel: ryugi (14px body, 24 / 20 / 17 / 16px).
// Headings stay at 1.35+ line height: a CJK glyph fills its em box, so a wrapped
// Chinese heading needs more gap than a Latin one. H5 and H6 never drop below
// the body size; H6 is told apart by colour.
const LAYOUTS: Record<DocumentLayout, LayoutValues> = {
  article: {
    fontSize: 16,
    headings: [
      { fontSize: '1.875em', lineHeight: 1.35, marginBottom: '0.6em', marginTop: 2.5 },
      { fontSize: '1.5em', lineHeight: 1.4, marginBottom: '0.5em', marginTop: 2.2 },
      { fontSize: '1.25em', lineHeight: 1.4, marginBottom: '0.4em', marginTop: 2 },
      { fontSize: '1.125em', lineHeight: 1.45, marginBottom: '0.35em', marginTop: 1.8 },
      { fontSize: '1em', lineHeight: 1.5, marginBottom: '0.3em', marginTop: 1.8 },
      { fontSize: '1em', lineHeight: 1.5, marginBottom: '0.3em', marginTop: 1.8 },
    ],
    paragraphGap: '1.25em',
  },
  panel: {
    fontSize: 14,
    headings: [
      { fontSize: '1.7143em', lineHeight: 1.35, marginBottom: '0.5em', marginTop: 2.5714 },
      { fontSize: '1.4286em', lineHeight: 1.4, marginBottom: '0.5em', marginTop: 2.5714 },
      { fontSize: '1.2143em', lineHeight: 1.45, marginBottom: '0.3529em', marginTop: 1.7143 },
      { fontSize: '1.1429em', lineHeight: 1.5, marginBottom: '0.4286em', marginTop: 1.4286 },
      { fontSize: '1em', lineHeight: 1.5, marginBottom: '0.4286em', marginTop: 1.4286 },
      { fontSize: '1em', lineHeight: 1.5, marginBottom: '0.4286em', marginTop: 1.4286 },
    ],
    paragraphGap: '1.1429em',
  },
};

/**
 * Body variables (set on the root's direct children, which the container query
 * can reach) and the heading scale of one layout, as nested CSS for a root class.
 */
export const getDocumentLayoutCss = (layout: DocumentLayout): string => {
  const { fontSize, headings, paragraphGap } = LAYOUTS[layout];
  const body = `> * {
  --lobe-markdown-font-size: var(--common-font-size, ${fontSize}px);
  --lobe-markdown-line-height: var(--common-line-height, 1.75);
  --lobe-markdown-paragraph-gap: ${paragraphGap};
}`;
  const heading = headings.map(
    (h, i) => `h${i + 1}${OUTSIDE_NESTED_CHAT} {
  margin-block: calc(${h.marginTop} * var(--lobe-markdown-font-size)) ${h.marginBottom};
  font-size: ${h.fontSize};
  line-height: ${h.lineHeight};
}`,
  );
  return [body, ...heading].join('\n');
};

/** Panel by default, article under either article query. */
export const getDocumentTypographyCss = (): string => {
  const article = getDocumentLayoutCss('article');
  return [
    getDocumentLayoutCss('panel'),
    ...ARTICLE_LAYOUT_QUERIES.map((query) => `${query} {\n${article}\n}`),
  ].join('\n');
};
