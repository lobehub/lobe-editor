import { createStaticStyles } from '@lobehub/ui';

export const styles = createStaticStyles(({ css, cssVar }) => ({
  bar: css`
    position: fixed;
    z-index: 1000;
    inset-inline: 16px;

    display: flex;
    gap: 2px;
    align-items: stretch;

    padding: 4px;
    border: 1px solid ${cssVar.colorBorderSecondary};
    border-radius: 16px;

    background: ${cssVar.colorBgElevated};
    box-shadow: ${cssVar.boxShadowSecondary};
  `,
  button: css`
    cursor: pointer;

    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    gap: 2px;
    align-items: center;
    justify-content: center;

    min-width: 0;
    height: 48px;
    padding-block: 0;
    padding-inline: 6px;
    border: 0;
    border-radius: 12px;

    font-size: 11px;
    color: ${cssVar.colorText};

    background: transparent;

    &:active {
      background: ${cssVar.colorFillSecondary};
    }
  `,
  danger: css`
    color: ${cssVar.colorError};
  `,
  label: css`
    overflow: hidden;
    max-width: 100%;
    text-overflow: ellipsis;
    white-space: nowrap;
  `,
}));
