import { createStaticStyles } from '@lobehub/ui';

import { inDocumentLayout } from '@/plugins/common/react/documentScope';

export const styles = createStaticStyles(
  ({ css, cssVar }) => css`
    position: relative;
    overflow: visible;
    margin-block: calc(var(--lobe-markdown-margin-multiple) * 0.5em)
      calc(var(--lobe-markdown-margin-multiple) * 0.5em + 16px);

    .lobe-editor-table-scroll-wrapper {
      position: relative;
      overflow: auto visible;
      margin-inline: calc(
        min(var(--lobe-table-bleed, 14px), var(--lobe-block-anchor-padding, 14px)) * -1
      );
    }

    .lobe-editor-table-scroll-indicator {
      pointer-events: none;

      position: absolute;
      z-index: 3;
      inset-block: 0;

      inline-size: 24px;

      opacity: 0;

      transition: opacity 0.12s ease;
    }

    .lobe-editor-table-scroll-indicator-visible {
      opacity: 1;
    }

    .lobe-editor-table-scroll-indicator-start {
      inset-inline-start: 0;
      background: linear-gradient(
        to right,
        color-mix(in srgb, ${cssVar.colorBgContainer} 82%, transparent),
        transparent
      );
    }

    .lobe-editor-table-scroll-indicator-end {
      inset-inline-start: 0;
      background: linear-gradient(
        to left,
        color-mix(in srgb, ${cssVar.colorBgContainer} 82%, transparent),
        transparent
      );
    }

    /*
     * These hosts belong to the table controller only. Keep the selector scoped
     * to the table root / scroll wrapper so a nested editor feature using the
     * generic toolbar class (for example a LiteXML DiffNode inside a cell) is
     * not made click-through or collapsed to zero height.
     */
    > .toolbar,
    > .toolbar-col,
    > .toolbar-row,
    > .lobe-editor-table-scroll-wrapper > .toolbar-col,
    > .lobe-editor-table-scroll-wrapper > .toolbar-row {
      pointer-events: none;

      position: absolute;
      z-index: 2;
      inset-block-start: 0;
      inset-inline-start: 0;

      width: max-content;
      height: 0;
    }

    .table-controller,
    .table-controller-col,
    .table-controller-row {
      pointer-events: none;
      position: relative;
      width: max-content;
      height: 0;
    }

    .table-controller-col .top,
    .table-controller-row .left,
    .table-controller-row .corner {
      pointer-events: all;
    }

    .editor_table {
      table-layout: fixed;
      border-spacing: 0;
      border-collapse: separate;

      width: fit-content;
      margin: 0;
      border: 1px solid ${cssVar.colorBorderSecondary};
      border-radius: 8px;

      text-align: start;
      text-indent: initial;
      text-wrap: pretty;
      word-break: auto-phrase;
      overflow-wrap: break-word;

      &[data-lobe-table-fluid] {
        width: 100%;
      }

      tr:first-of-type > .editor_table_cell_header {
        font-size: 0.8125em;
        font-weight: 500;
        color: ${cssVar.colorTextSecondary};
        background-color: ${cssVar.colorFillTertiary};
      }

      tr:last-of-type > .editor_table_cell {
        border-block-end: 0;
      }

      tr:first-of-type > .editor_table_cell:first-child {
        border-start-start-radius: 7px;
      }

      tr:first-of-type > .editor_table_cell:last-child {
        border-start-end-radius: 7px;
      }

      tr:last-of-type > .editor_table_cell:first-child {
        border-end-start-radius: 7px;
      }

      tr:last-of-type > .editor_table_cell:last-child {
        border-end-end-radius: 7px;
      }
    }

    .lobe-editor-table-layout-toggle {
      position: absolute;
      z-index: 4;
      inset-block-start: -11px;
      inset-inline-end: 8px;

      display: none;
      gap: 2px;

      padding: 2px;
      border: 1px solid ${cssVar.colorBorderSecondary};
      border-radius: 6px;

      background: ${cssVar.colorBgContainer};

      button {
        cursor: pointer;

        display: grid;
        place-items: center;

        width: 24px;
        height: 20px;
        padding: 0;
        border: 0;
        border-radius: 4px;

        color: ${cssVar.colorTextTertiary};

        background: transparent;
      }

      button[aria-pressed='true'] {
        color: ${cssVar.colorText};
        background: ${cssVar.colorFillSecondary};
      }
    }

    &[data-lobe-table-auto='list'] .lobe-editor-table-layout-toggle,
    &[data-lobe-table-auto='pinned'] .lobe-editor-table-layout-toggle {
      display: flex;
    }

    &[data-lobe-table-layout='list'] {
      .lobe-editor-table-scroll-wrapper {
        overflow: visible;
      }

      .lobe-editor-table-scroll-indicator,
      > .toolbar-col,
      > .toolbar-row,
      > .lobe-editor-table-scroll-wrapper > .toolbar-col,
      > .lobe-editor-table-scroll-wrapper > .toolbar-row {
        display: none;
      }

      .editor_table {
        display: block;
        width: 100% !important;
        min-width: 0 !important;
      }

      .editor_table > colgroup {
        display: none;
      }

      .editor_table > tbody {
        display: block;
      }

      .editor_table tr {
        display: block;
        height: auto !important;
        padding-block: 12px;
        padding-inline: 14px;
        border-block-end: 1px solid ${cssVar.colorBorderSecondary};
      }

      .editor_table tr:last-of-type {
        border-block-end: 0;
      }

      &[data-lobe-table-label-row] .editor_table tr:first-of-type {
        display: none;
      }

      [contenteditable='true'] &[data-lobe-table-label-row] .editor_table tr:first-of-type {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;

        padding-block: 8px;
        padding-inline: 14px 72px;

        font-size: 0.8125em;
        color: ${cssVar.colorTextSecondary};

        background-color: ${cssVar.colorFillQuaternary};
      }

      [contenteditable='true']
        &[data-lobe-table-label-row]
        .editor_table
        tr:first-of-type
        > .editor_table_cell {
        display: block;

        min-width: 1em;
        margin: 0;
        padding-block: 0;
        padding-inline: 6px;
        border-radius: 4px !important;

        font-weight: 400;

        background-color: ${cssVar.colorFillTertiary};
      }

      .editor_table .editor_table_cell {
        display: grid;
        grid-template-columns: 64px minmax(0, 1fr);
        column-gap: 12px;

        width: auto !important;
        padding: 0;
        border: 0;
        border-radius: 0 !important;

        background-color: transparent;
      }

      .editor_table .editor_table_cell > * {
        grid-column: 2;
        margin-block: 0;
      }

      .editor_table .editor_table_cell::before {
        content: attr(data-lobe-table-label);

        grid-column: 1;
        grid-row: 1 / span 20;

        font-size: 0.8125em;
        line-height: 1.8;
        color: ${cssVar.colorTextSecondary};
      }

      .editor_table .editor_table_cell:not([data-lobe-table-label]) {
        grid-template-columns: minmax(0, 1fr);
      }

      .editor_table .editor_table_cell:not([data-lobe-table-label])::before,
      .editor_table .editor_table_cell:first-child::before {
        content: none;
      }

      .editor_table .editor_table_cell:not([data-lobe-table-label]) > *,
      .editor_table .editor_table_cell:first-child > * {
        grid-column: 1;
      }

      .editor_table .editor_table_cell:first-child {
        grid-template-columns: minmax(0, 1fr);
        margin-block-end: 6px;
        font-weight: 600;
      }

      .editor_table .editor_table_cell + .editor_table_cell {
        margin-block-start: 2px;
      }
    }

    &[data-lobe-table-layout='pinned'] .editor_table {
      min-width: var(--lobe-table-min-width);
      font-variant-numeric: tabular-nums;

      tr > .editor_table_cell:first-child {
        position: sticky;
        z-index: 1;
        inset-inline-start: 0;

        background-color: ${cssVar.colorBgContainer};
        box-shadow: 6px 0 8px -6px color-mix(in srgb, ${cssVar.colorText} 18%, transparent);
      }

      tr:first-of-type > .editor_table_cell_header:first-child {
        background:
          linear-gradient(${cssVar.colorFillTertiary}, ${cssVar.colorFillTertiary}),
          ${cssVar.colorBgContainer};
      }
    }

    code {
      word-break: break-word;
    }

    .editor_table_cell_header {
      font-weight: normal;
    }

    .editor_table_cell {
      position: relative;

      overflow: auto;

      width: 75px;
      padding-block: 10px;
      padding-inline: 14px;
      border: 0;
      border-block-end: 1px solid ${cssVar.colorBorderSecondary};

      text-align: start;
      vertical-align: top;

      outline: none;
    }

    .editor_table_cell_selected {
      background-color: color-mix(in srgb, ${cssVar.yellow} 3%, transparent);
      caret-color: transparent;
    }

    .lobe-editor-table-delete-preview {
      background-color: color-mix(in srgb, ${cssVar.colorError} 20%, transparent) !important;
    }

    /* Document layouts: smaller type with aligned digits, so tables read as data. */
    ${inDocumentLayout()} .editor_table {
      font-size: 0.875em;
      font-variant-numeric: tabular-nums;
      line-height: 1.6;

      /* Header row: haklex weight and size; colour and fill come from the base rule. */
      tr:first-of-type > .editor_table_cell_header {
        font-size: 0.9286em;
        font-weight: 600;
      }
    }
  `,
);

export const selectionOutlineStyles = createStaticStyles(({ css, cssVar }) => ({
  outline: css`
    pointer-events: none;

    position: fixed;
    z-index: 3;

    box-sizing: border-box;
    border: 1.5px solid color-mix(in srgb, ${cssVar.colorText} 22%, transparent);
    border-radius: 3px;
  `,
}));
