import { createStaticStyles } from '@lobehub/ui';

export const styles = createStaticStyles(({ css, cssVar }) => ({
  bar: css`
    position: fixed;
    z-index: 1000;
    inset-inline: 16px;

    overflow-x: auto;
    display: flex;
    gap: 2px;
    align-items: center;

    padding: 4px;

    scrollbar-width: none;
    border: 1px solid ${cssVar.colorBorderSecondary};
    border-radius: 22px;

    background: ${cssVar.colorBgElevated};
    box-shadow: ${cssVar.boxShadowSecondary};
  `,
  button: css`
    cursor: pointer;

    display: flex;
    flex: none;
    gap: 4px;
    align-items: center;

    height: 36px;
    padding-block: 0;
    padding-inline: 10px;
    border: 0;
    border-radius: 18px;

    font-size: 13px;
    color: ${cssVar.colorText};

    white-space: nowrap;

    background: transparent;

    &:active {
      background: ${cssVar.colorFillSecondary};
    }
  `,
  danger: css`
    color: ${cssVar.colorError};
  `,
}));
