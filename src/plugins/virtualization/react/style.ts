import { createStaticStyles } from '@lobehub/ui';

export const styles = createStaticStyles(({ css, cssVar }) => ({
  /** The element block offsets are measured from (the locator's content element). */
  content: css`
    position: relative;
    width: 100%;
  `,
  canvas: css`
    position: relative;
    overflow-anchor: none;
    width: 100%;

    /*
     * Each island holds one block, so it is its root's first and last child. The document layout
     * reads data-document-first / -last / data-after-heading instead (documentScope.ts); the chat
     * layout's paragraph rules are put back here.
     */
    [data-lobe-editor-variant='chat']
      &
      [data-virtual-editor-content]
      > p:not([data-document-first]) {
      margin-block-start: calc(var(--lobe-markdown-margin-multiple) * 0.5em);
    }

    [data-lobe-editor-variant='chat']
      &
      [data-virtual-editor-content]
      > p:not([data-document-last]) {
      margin-block-end: calc(var(--lobe-markdown-margin-multiple) * 0.5em);
    }

    /* Cmd+A selects the whole document in the document editor (document-selection.ts). */
    &[data-document-selected] [data-virtual-editor-content] {
      background-color: ${cssVar.colorPrimaryBg};
    }

    &[data-document-selected] [data-virtual-editor-content] ::selection {
      background-color: transparent;
    }

    /* Document find paints matches with CSS Custom Highlights (see createDocumentFind). */
    ::highlight(lobe-editor-find) {
      background-color: ${cssVar.colorWarningBg};
    }

    ::highlight(lobe-editor-find-current) {
      color: ${cssVar.colorBgLayout};
      background-color: ${cssVar.colorWarning};
    }
  `,
  /** The row drag handle, in the gutter left of the block. */
  handle: css`
    cursor: grab;

    position: absolute;
    z-index: 1;
    inset-block-start: 4px;
    inset-inline-start: -22px;

    width: 14px;
    height: 18px;
    border-radius: 4px;

    opacity: 0;
    background: radial-gradient(circle, ${cssVar.colorTextQuaternary} 1.5px, transparent 1.6px) 0
      0 / 7px 6px;

    transition: opacity 0.15s;

    [data-virtual-editor-slot]:hover > & {
      opacity: 1;
    }

    &:hover {
      background-color: ${cssVar.colorFillTertiary};
    }
  `,
  actions: css`
    position: absolute;
    z-index: 1;
    inset-block-start: 3px;
    inset-inline-start: -46px;

    display: flex;

    opacity: 0;

    transition: opacity 0.15s;

    [data-virtual-editor-slot]:hover > & {
      opacity: 1;
    }
  `,
  action: css`
    cursor: pointer;

    display: flex;
    align-items: center;
    justify-content: center;

    width: 20px;
    height: 20px;
    padding: 0;
    border: none;
    border-radius: 4px;

    color: ${cssVar.colorTextQuaternary};

    background: none;

    &:hover {
      color: ${cssVar.colorTextSecondary};
      background-color: ${cssVar.colorFillTertiary};
    }
  `,
  dropLine: css`
    pointer-events: none;

    position: absolute;
    z-index: 2;
    inset-block-start: -1px;
    inset-inline: 0;

    height: 2px;
    border-radius: 1px;

    background: ${cssVar.colorPrimary};
  `,
  island: css`
    display: flow-root;
    width: 100%;
    outline: none;
  `,
  slot: css`
    position: absolute;
    inset-block-start: 0;
    inset-inline-start: 0;

    display: flow-root;

    width: 100%;
  `,
}));
