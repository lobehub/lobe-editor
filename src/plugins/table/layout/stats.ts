import type { TableStats } from './decide';

const NUMERIC_TEXT =
  /^[+\-−]?[$¥€£]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s?(?:%|[A-Za-z\u4E00-\u9FFF]{1,3})?$/u;

export function isNumericText(text: string): boolean {
  return NUMERIC_TEXT.test(text.trim());
}

export function normalizeCellText(cell: Element): string {
  return (cell.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

const isHeaderCell = (cell: HTMLTableCellElement) =>
  cell.tagName === 'TH' || cell.classList.contains('editor_table_cell_header');

function readColWidths(table: HTMLTableElement): number[] | null {
  if (table.dataset.lobeTableFluid) {
    return null;
  }
  const cols = [...table.querySelectorAll(':scope > colgroup > col')] as HTMLElement[];
  if (cols.length === 0) {
    return null;
  }
  const widths = cols.map((col) => Number.parseFloat(col.style.width));
  return widths.every((width) => Number.isFinite(width) && width > 0) ? widths : null;
}

export function readTableStats(table: HTMLTableElement): TableStats {
  const rows = [...table.rows];
  const firstRow = rows[0];
  const hasHeaderRow =
    !!firstRow && firstRow.cells.length > 0 && [...firstRow.cells].every(isHeaderCell);
  const hasLabelRow = hasHeaderRow || rows.length > 1;
  const bodyRows = hasLabelRow ? rows.slice(1) : rows;

  let hasMergedCells = false;
  let widestRow = 0;
  for (const row of rows) {
    let span = 0;
    for (const cell of row.cells) {
      span += cell.colSpan;
      if (cell.colSpan > 1 || cell.rowSpan > 1) {
        hasMergedCells = true;
      }
    }
    widestRow = Math.max(widestRow, span);
  }

  let filled = 0;
  let numeric = 0;
  for (const row of bodyRows) {
    for (const cell of [...row.cells].slice(1)) {
      const text = normalizeCellText(cell);
      if (!text) continue;
      filled += 1;
      if (isNumericText(text)) numeric += 1;
    }
  }

  const colCount = table.querySelectorAll(':scope > colgroup > col').length || widestRow;

  return {
    colCount,
    colWidths: readColWidths(table),
    hasHeaderRow,
    hasLabelRow,
    hasMergedCells,
    headerLabels: hasLabelRow ? [...firstRow.cells].map(normalizeCellText) : [],
    numericRatio: filled === 0 ? 0 : numeric / filled,
    rowCount: bodyRows.length,
  };
}
