import { createStaticStyles } from '@lobehub/ui';

import { inDocumentLayout } from '@/plugins/common/react/documentScope';

export const styles = createStaticStyles(
  ({ css, cssVar }) => css`
    cursor: pointer;

    display: flex;
    align-items: center;

    width: 100%;
    height: calc(var(--lobe-markdown-margin-multiple) * 1em);
    margin-block: calc(var(--lobe-markdown-margin-multiple) * 1em);
    border-radius: ${cssVar.borderRadiusSM};

    hr {
      width: 100%;
      border-color: ${cssVar.colorBorder};
      border-style: dashed;
      border-width: 1px;
      border-block-start: none;
      border-inline-start: none;
      border-inline-end: none;
    }

    &.selected {
      outline: 2px solid ${cssVar.yellow};
      outline-offset: 0;
    }

    /* Document layouts: a short centred rule instead of a full-width dashed line. */
    ${inDocumentLayout()} hr {
      width: 60px;
      margin-inline: auto;
      border-block-end-style: solid;
    }
  `,
);
