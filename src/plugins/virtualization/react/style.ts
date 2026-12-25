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

    /* Document find paints matches with CSS Custom Highlights (see createDocumentFind). */
    ::highlight(lobe-editor-find) {
      background-color: ${cssVar.colorWarningBg};
    }

    ::highlight(lobe-editor-find-current) {
      color: ${cssVar.colorBgLayout};
      background-color: ${cssVar.colorWarning};
    }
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
