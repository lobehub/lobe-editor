import { cx } from '@lobehub/ui';
import type { CSSProperties } from 'react';

import { type EditorTypographyTheme, getCommonCSSVariables } from './cssVariables';
import { EDITOR_VARIANT_ATTRIBUTE, getEditorVariantAttribute } from './documentScope';
import { styles } from './style';

export interface EditorRootOptions {
  className?: string;
  style?: CSSProperties;
  theme?: EditorTypographyTheme;
  variant?: 'default' | 'chat';
}

/**
 * Class, variant attribute and `--common-*` variables of an editor surface root. Shared by the
 * standard and the virtualized surface so a long document reads like a short one.
 */
export const getEditorRootProps = ({
  className,
  style,
  theme = {},
  variant,
}: EditorRootOptions) => {
  const { fontSize, headerMultiple, lineHeight, marginMultiple } = theme;
  return {
    className: cx(
      styles.root,
      variant === 'chat' ? styles.variant : styles.documentVariant,
      className,
    ),
    [EDITOR_VARIANT_ATTRIBUTE]: getEditorVariantAttribute(variant),
    style: {
      ...getCommonCSSVariables(
        variant,
        { fontSize, headerMultiple, lineHeight, marginMultiple },
        { fontSize: style?.fontSize, lineHeight: style?.lineHeight },
      ),
      ...style,
    } as CSSProperties,
  };
};
