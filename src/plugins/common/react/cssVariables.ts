export type EditorTypographyVariant = 'default' | 'chat';

/** The part of a host's inline `style` that document layouts read. */
export interface EditorTypographyStyle {
  fontSize?: number | string;
  lineHeight?: number | string;
}

export interface EditorTypographyTheme {
  fontSize?: number;
  headerMultiple?: number;
  lineHeight?: number;
  marginMultiple?: number;
}

/**
 * The `--common-*` variables an editor or renderer root sets inline.
 *
 * Chat sets every value. Document layouts (`default`) leave font size and line
 * height unset unless the host passes them (`theme` first, then the root's
 * inline `style`), so the container query in `style.ts` can pick the article
 * or panel values from the editor's width. Chat ignores `style`: the inline
 * font-size already applies there by inheritance.
 */
export const getCommonCSSVariables = (
  variant: EditorTypographyVariant | undefined,
  theme: EditorTypographyTheme = {},
  style: EditorTypographyStyle = {},
): Record<string, string> => {
  if (variant === 'chat') {
    const { fontSize = 14, headerMultiple = 0.25, lineHeight = 1.4, marginMultiple = 1 } = theme;
    return {
      '--common-font-size': `${fontSize}px`,
      '--common-header-multiple': String(headerMultiple),
      '--common-line-height': String(lineHeight),
      '--common-margin-multiple': String(marginMultiple),
    };
  }

  const { headerMultiple = 0.6, marginMultiple = 2 } = theme;
  const fontSize = theme.fontSize ?? style.fontSize;
  const lineHeight = theme.lineHeight ?? style.lineHeight;
  const variables: Record<string, string> = {};
  if (fontSize !== undefined) {
    variables['--common-font-size'] = typeof fontSize === 'number' ? `${fontSize}px` : fontSize;
  }
  variables['--common-header-multiple'] = String(headerMultiple);
  if (lineHeight !== undefined) variables['--common-line-height'] = String(lineHeight);
  variables['--common-margin-multiple'] = String(marginMultiple);
  return variables;
};
