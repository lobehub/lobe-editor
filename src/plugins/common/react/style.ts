import { createStaticStyles, cx, keyframes } from '@lobehub/ui';

import type { CommonPluginOptions } from '../plugin';
import { DOCUMENT_CONTAINER_NAME, getDocumentTypographyCss } from './documentLayout';
import { OUTSIDE_NESTED_CHAT as G } from './documentScope';
import { styles as placeholderStyles } from './Placeholder/style';

// Built outside the template: emotion inlines the styles of a bare registered class name.
const placeholderSelector = `.${placeholderStyles.placeholder}`;

const cursorBlink = keyframes`
  to {
    visibility: hidden;
  }
`;

export const themeStyles = createStaticStyles(({ css, cssVar }) => ({
  quote: 'editor_quote',
  textBold_false: css`
    font-weight: unset;
  `,
  textBold_true: css`
    font-weight: bold;
  `,
  textCode: 'editor_code',
  textItalic_false: css`
    font-style: unset;
  `,
  textItalic_true: css`
    font-style: italic;
  `,
  textStrikethrough_false: css`
    text-decoration: unset;
  `,
  textStrikethrough_true: css`
    color: ${cssVar.colorTextDescription};
    text-decoration: line-through;
  `,
  textUnderlineStrikethrough_false: css`
    text-decoration: unset;
  `,
  textUnderlineStrikethrough_true: css`
    text-decoration: underline line-through;
  `,
  textUnderline_false: css`
    text-decoration: unset;
  `,
  textUnderline_true: css`
    text-decoration: underline;
  `,
}));

const isMarkdownFormatEnabled = (
  markdownOption: CommonPluginOptions['markdownOption'],
  format: 'bold' | 'italic' | 'strikethrough' | 'underline' | 'underlineStrikethrough',
) =>
  markdownOption === true ||
  (typeof markdownOption === 'object' && markdownOption[format] === true);

export const getMarkdownThemeStyles = (markdownOption: CommonPluginOptions['markdownOption']) => ({
  quote: themeStyles.quote,
  textBold: isMarkdownFormatEnabled(markdownOption, 'bold')
    ? themeStyles.textBold_true
    : themeStyles.textBold_false,
  textCode: themeStyles.textCode,
  textItalic: isMarkdownFormatEnabled(markdownOption, 'italic')
    ? themeStyles.textItalic_true
    : themeStyles.textItalic_false,
  textStrikethrough: isMarkdownFormatEnabled(markdownOption, 'strikethrough')
    ? themeStyles.textStrikethrough_true
    : themeStyles.textStrikethrough_false,
  textUnderline: isMarkdownFormatEnabled(markdownOption, 'underline')
    ? themeStyles.textUnderline_true
    : themeStyles.textUnderline_false,
  textUnderlineStrikethrough: isMarkdownFormatEnabled(markdownOption, 'underlineStrikethrough')
    ? themeStyles.textUnderlineStrikethrough_true
    : themeStyles.textUnderlineStrikethrough_false,
});

export const styles = createStaticStyles(({ css, cssVar }) => {
  const __root = css`
    --lobe-markdown-font-size: var(--common-font-size, 16px);
    --lobe-markdown-header-multiple: var(--common-header-multiple, 1);
    --lobe-markdown-margin-multiple: var(--common-margin-multiple, 2);
    --lobe-markdown-line-height: var(--common-line-height, 1.6);
    --lobe-markdown-border-radius: ${cssVar.borderRadiusLG};
    --lobe-markdown-border-color: ${cssVar.colorFillQuaternary};

    position: relative;

    display: flex;
    flex-direction: column;

    width: 100%;
    max-width: 100%;
    height: 100%;

    font-size: var(--lobe-markdown-font-size);
    line-height: var(--lobe-markdown-line-height);
    word-break: break-word;

    [data-placeholder] {
      position: relative;
    }

    [data-placeholder]::after {
      pointer-events: none;
      content: attr(data-placeholder);
      user-select: none;

      position: absolute;
      inset-block-start: 50%;
      transform: translateY(-50%);

      padding-inline-start: 2px;

      color: ${cssVar.colorTextDescription};
      white-space: nowrap;
    }

    [data-lexical-cursor='true'] {
      pointer-events: none;
      position: absolute;
      display: block;

      &::after {
        content: '';

        position: absolute;
        inset-block-start: -2px;

        display: block;

        width: 20px;
        border-block-start: 1px solid ${cssVar.colorText};

        animation: ${cursorBlink} 1.1s steps(2, start) infinite;
      }
    }
  `;

  const header = css`
    h1,
    h2,
    h3,
    h4,
    h5,
    h6 {
      margin-block: max(
        calc(var(--lobe-markdown-header-multiple) * var(--lobe-markdown-margin-multiple) * 0.4em),
        var(--lobe-markdown-font-size)
      );
      font-weight: bold;
      line-height: 1.25;
    }

    h1 {
      font-size: calc(
        var(--lobe-markdown-font-size) * (1 + 1.5 * var(--lobe-markdown-header-multiple))
      );
    }

    h2 {
      font-size: calc(var(--lobe-markdown-font-size) * (1 + var(--lobe-markdown-header-multiple)));
    }

    h3 {
      font-size: calc(
        var(--lobe-markdown-font-size) * (1 + 0.5 * var(--lobe-markdown-header-multiple))
      );
    }

    h4 {
      font-size: calc(
        var(--lobe-markdown-font-size) * (1 + 0.25 * var(--lobe-markdown-header-multiple))
      );
    }

    h5,
    h6 {
      font-size: calc(var(--lobe-markdown-font-size) * 1);
    }

    [data-heading-hidden='true'] {
      display: none !important;
    }

    [data-heading-folded='true']::after {
      content: '…';
      user-select: none;
      margin-inline-start: 0.25em;
      color: ${cssVar.colorTextQuaternary};
    }
  `;

  const p = css`
    p {
      margin-block: 4px;
      line-height: var(--lobe-markdown-line-height);
      letter-spacing: 0.02em;

      &:not(:first-child) {
        margin-block-start: calc(var(--lobe-markdown-margin-multiple) * 0.5em);
      }

      &:not(:last-child) {
        margin-block-end: calc(var(--lobe-markdown-margin-multiple) * 0.5em);
      }
    }
  `;

  const blockquote = css`
    .editor_quote {
      margin-block: calc(var(--lobe-markdown-margin-multiple) * 0.5em);
      margin-inline: 0;
      padding-block: 0;
      padding-inline: 1em;
      border-inline-start: solid 4px ${cssVar.colorBorder};

      color: ${cssVar.colorTextSecondary};
    }
  `;

  const code = css`
    .editor_code {
      display: inline;

      margin-inline: 0.25em;
      padding-block: 0.2em;
      padding-inline: 0.4em;
      border: 1px solid var(--lobe-markdown-border-color);
      border-radius: 0.25em;

      font-family: ${cssVar.fontFamilyCode};
      font-size: 0.875em;
      line-height: 1;
      word-break: break-word;
      white-space: break-spaces;

      background: ${cssVar.colorFillSecondary};
    }
  `;

  /*
   * Document layouts (every variant but chat). The root is a size container; its
   * direct children (content, placeholder) take the panel values, switched to
   * article from a 720px container or on a phone-width viewport
   * (see documentLayout.ts). Host overrides arrive as --common-*.
   * Element rules carry G (OUTSIDE_NESTED_CHAT) so a chat editor nested in a
   * document keeps its own look.
   */
  const documentContainer = css`
    container: ${DOCUMENT_CONTAINER_NAME} / inline-size;

    > * {
      font-size: var(--lobe-markdown-font-size);
      line-height: var(--lobe-markdown-line-height);
    }

    /* Sits on the first paragraph, which starts flush in document layouts. */
    ${placeholderSelector} {
      margin-block: 0;
      letter-spacing: normal;
    }
  `;

  const documentHeader = css`
    h1${G}, h2${G}, h3${G}, h4${G}, h5${G}, h6${G} {
      font-weight: 600;
    }

    h1${G} {
      font-weight: 700;
    }

    h2${G} {
      font-weight: 650;
    }

    /* Tight tracking suits large Latin type; CJK headings keep solid setting. */
    h1${G}:not(:lang(zh), :lang(ja), :lang(ko)) {
      letter-spacing: -0.015em;
    }

    h2${G}:not(:lang(zh), :lang(ja), :lang(ko)) {
      letter-spacing: -0.01em;
    }

    h6${G} {
      color: ${cssVar.colorTextSecondary};
    }

    ${getDocumentTypographyCss()}

    & :is(h1, h2, h3, h4, h5, h6):first-child${G} {
      margin-block-start: 0;
    }
  `;

  // Same rules as the end of `header`; chat keeps its own copy so its CSS is unchanged.
  const documentHeadingFold = css`
    [data-heading-hidden='true'] {
      display: none !important;
    }

    [data-heading-folded='true']::after {
      content: '…';
      user-select: none;
      margin-inline-start: 0.25em;
      color: ${cssVar.colorTextQuaternary};
    }
  `;

  const documentP = css`
    p${G} {
      margin-block: var(--lobe-markdown-paragraph-gap);

      &:first-child {
        margin-block-start: 0;
      }

      &:last-child {
        margin-block-end: 0;
      }
    }
  `;

  const documentBlockquote = css`
    .editor_quote${G} {
      margin-block: var(--lobe-markdown-paragraph-gap);
      margin-inline: 0;
      padding-block: 0;
      padding-inline: 1em 0;
      border-inline-start: solid 2px ${cssVar.colorBorder};

      color: ${cssVar.colorTextSecondary};
    }
  `;

  /*
   * The block after a heading starts flush, so the heading's own (smaller)
   * bottom margin sets the gap. The second selector covers the first child of
   * that block: a decorator's inner element (code block, hr) or a list's first
   * item, whose top margin would otherwise collapse through into the gap.
   * Weight (0,2,1) beats every plugin document rule, which inDocumentLayout()
   * keeps at the plugin selector's own weight. The leading `& ` is needed:
   * stylis attaches a selector that starts with `:` to the class itself.
   */
  const documentAfterHeading = css`
    &
      :is(h1, h2, h3, h4, h5, h6)
      + :not(:first-child, h1, h2, h3, h4, h5, h6)${G},
      &
      :is(h1, h2, h3, h4, h5, h6)
      + *
      > :first-child${G} {
      margin-block-start: 0;
    }
  `;

  /* A heading right after another keeps a reduced gap instead of starting flush. */
  const documentHeadingAfterHeading = css`
    & :is(h1, h2, h3, h4, h5, h6) + :is(h1, h2, h3, h4, h5, h6)${G} {
      margin-block-start: 0.9em;
    }
  `;

  /* Browsers add CJK–Latin spacing on their own (text-autospace); a wide margin doubles it. */
  const documentCode = css`
    .editor_code${G} {
      margin-inline: 0.1em;
    }
  `;

  const editorContent = css`
    flex: 1;
    min-height: 0;
    outline: none;
  `;

  return {
    blockquote,
    code,
    documentVariant: cx(
      documentContainer,
      documentHeader,
      documentHeadingFold,
      documentP,
      documentBlockquote,
      code,
      documentCode,
      documentAfterHeading,
      documentHeadingAfterHeading,
    ),
    editorContent,
    header,
    p,
    root: __root,
    variant: cx(header, p, blockquote, code),
  };
});
