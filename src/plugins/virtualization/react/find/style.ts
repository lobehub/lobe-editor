import { createStaticStyles } from '@lobehub/ui';

export const styles = createStaticStyles(({ css, cssVar }) => ({
  bar: css`
    position: fixed;
    z-index: 1000;

    width: min(360px, calc(100vw - 32px));
    padding: 6px;
    border: 1px solid ${cssVar.colorBorderSecondary};
    border-radius: ${cssVar.borderRadiusLG};

    background: ${cssVar.colorBgElevated};
    box-shadow: ${cssVar.boxShadowSecondary};
  `,
  // An ActionIcon centres its 14px glyph in a 24px button: pull the trailing group out by that
  // inset so the close glyph sits as far from the edge as the search glyph on the other side.
  actions: css`
    margin-inline-end: -5px;
  `,
  status: css`
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: ${cssVar.colorTextTertiary};
    white-space: nowrap;
  `,
}));
