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
  /** Space above: a length, or a multiple of the body font size */
  marginTop: number | string;
  /** Space below: a length, or in the heading's own em */
  marginBottom: string;
}

interface BodyScale {
  /** Body font size in px, unless the host sets --common-font-size */
  fontSize: number;
  lineHeight: number;
}

interface LayoutValues extends BodyScale {
  /** Chinese text: one step larger with more leading, as Han strokes are dense */
  chinese?: BodyScale;
  headings: [HeadingScale, HeadingScale, HeadingScale, HeadingScale, HeadingScale, HeadingScale];
  paragraphGap: string;
}

// Both follow ryugi's document type. article: 14px body (15px Chinese, 1.8 leading),
// headings 24 / 20 / 17px, then the body size; paragraphs 16px apart; a heading has
// far more room above than below. panel: 14px body, 24 / 20 / 17 / 16px.
// Headings stay at 1.35+ line height: a CJK glyph fills its em box, so a wrapped
// Chinese heading needs more gap than a Latin one. H4 to H6 never drop below the
// body size; H6 is told apart by colour.
const LAYOUTS: Record<DocumentLayout, LayoutValues> = {
  article: {
    chinese: { fontSize: 15, lineHeight: 1.8 },
    fontSize: 14,
    headings: [
      { fontSize: '24px', lineHeight: 1.35, marginBottom: '12px', marginTop: '36px' },
      { fontSize: '20px', lineHeight: 1.4, marginBottom: '10px', marginTop: '36px' },
      { fontSize: '17px', lineHeight: 1.45, marginBottom: '6px', marginTop: '24px' },
      { fontSize: '1em', lineHeight: 1.5, marginBottom: '6px', marginTop: '20px' },
      { fontSize: '1em', lineHeight: 1.5, marginBottom: '6px', marginTop: '20px' },
      { fontSize: '1em', lineHeight: 1.5, marginBottom: '6px', marginTop: '20px' },
    ],
    lineHeight: 1.75,
    paragraphGap: '16px',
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
    lineHeight: 1.75,
    paragraphGap: '1.1429em',
  },
};

/** On a phone the article body is two steps larger: 16px, 17px for Chinese. */
const PHONE_BODY: BodyScale = { fontSize: 16, lineHeight: 1.75 };
const PHONE_CHINESE_BODY: BodyScale = { fontSize: 17, lineHeight: 1.8 };

const bodyVariables = ({ fontSize, lineHeight }: BodyScale) =>
  `  --lobe-markdown-font-size: var(--common-font-size, ${fontSize}px);
  --lobe-markdown-line-height: var(--common-line-height, ${lineHeight});`;

/**
 * Body variables (set on the root's direct children, which the container query
 * can reach) and the heading scale of one layout, as nested CSS for a root class.
 */
export const getDocumentLayoutCss = (layout: DocumentLayout): string => {
  const { chinese, headings, paragraphGap } = LAYOUTS[layout];
  const body = `> * {
${bodyVariables(LAYOUTS[layout])}
  --lobe-markdown-paragraph-gap: ${paragraphGap};
}`;
  const chineseBody = chinese ? [`> *:lang(zh) {\n${bodyVariables(chinese)}\n}`] : [];
  const heading = headings.map((h, i) => {
    const marginTop =
      typeof h.marginTop === 'number'
        ? `calc(${h.marginTop} * var(--lobe-markdown-font-size))`
        : h.marginTop;
    return `h${i + 1}${OUTSIDE_NESTED_CHAT} {
  margin-block: ${marginTop} ${h.marginBottom};
  font-size: ${h.fontSize};
  line-height: ${h.lineHeight};
}`;
  });
  return [body, ...chineseBody, ...heading].join('\n');
};

/** Panel by default, article under either article query, larger body on a phone. */
export const getDocumentTypographyCss = (): string => {
  const article = getDocumentLayoutCss('article');
  const phone = `@media (max-width: ${DOCUMENT_PHONE_MAX_WIDTH}px) {
> * {
${bodyVariables(PHONE_BODY)}
}
> *:lang(zh) {
${bodyVariables(PHONE_CHINESE_BODY)}
}
}`;
  return [
    getDocumentLayoutCss('panel'),
    ...ARTICLE_LAYOUT_QUERIES.map((query) => `${query} {\n${article}\n}`),
    phone,
  ].join('\n');
};
