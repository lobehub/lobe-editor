import { cx } from '@lobehub/ui';

import {
  type EditorTypographyStyle,
  type EditorTypographyVariant,
  getCommonCSSVariables,
} from '@/plugins/common/react/cssVariables';
import { styles as commonStyles } from '@/plugins/common/react/style';
import { styles as imageStyles } from '@/plugins/image/react/style';
import { styles as listStyles } from '@/plugins/list/react/style';
import { styles as mathStyles } from '@/plugins/math/react/style';
import { styles as mentionStyles } from '@/plugins/mention/react/style';
import { styles as tableStyles } from '@/plugins/table/react/style';

export function getRendererClassName(className?: string, variant?: EditorTypographyVariant) {
  return cx(
    commonStyles.root,
    variant === 'chat' ? commonStyles.variant : commonStyles.documentVariant,
    className,
  );
}

export function getListClassName(listType: string) {
  const semantic = listType === 'number' ? 'editor_listOrdered' : 'editor_listUnordered';
  return cx(semantic, listStyles);
}

export function getTableWrapperClassName() {
  return cx('editor_table_scrollable_wrapper', tableStyles);
}

export function getMathInlineClassName() {
  return mathStyles.mathInline;
}

export function getMathBlockClassName() {
  return mathStyles.mathBlock;
}

export function getImageClassName() {
  return imageStyles.image;
}

export function getBlockImageClassName() {
  return imageStyles.blockImage;
}

export function getMentionClassName() {
  return cx('editor_mention', mentionStyles.mention);
}

export function getCSSVariables(
  variant?: EditorTypographyVariant,
  style?: EditorTypographyStyle,
): Record<string, string> {
  return {
    ...getCommonCSSVariables(variant, {}, style),
    '--lobe-table-bleed': variant === 'chat' ? '0px' : '14px',
  };
}
