import { createStaticStyles } from '@lobehub/ui';

export const styles = createStaticStyles(({ css, cssVar }) => ({
  file: css`
    user-select: none;

    display: inline-block;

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

    span {
      user-select: none;
    }

    &.selected {
      color: #000;
      background: ${cssVar.yellow};
    }
  `,
  fileAction: css`
    cursor: pointer;

    display: inline-flex;
    align-items: center;
    justify-content: center;

    padding: 0.15em;
    border-radius: 0.25em;

    color: ${cssVar.colorTextTertiary};
    text-decoration: none;

    &:hover {
      color: ${cssVar.colorText};
      background: ${cssVar.colorFillTertiary};
    }
  `,
  // Baseline-aligned so the chip's baseline is the file name's and the name sits on the
  // surrounding text's line; the icon and the actions centre on the row instead.
  fileContent: css`
    display: inline-flex;
    gap: 0.2em;
    align-items: baseline;

    > img,
    > [data-file-actions] {
      align-self: center;
    }
  `,
  fileActions: css`
    display: inline-flex;
    gap: 0.1em;
    align-items: center;
    margin-inline-start: 0.2em;
  `,
  // As tall as the 18px icon: the row's centred icon and actions then share the name's centre.
  fileName: css`
    line-height: 18px;
    word-break: break-word;
  `,
}));
