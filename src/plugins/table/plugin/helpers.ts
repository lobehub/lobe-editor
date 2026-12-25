import { TableCellHeaderStates } from '@lexical/table';
import type { LexicalNode } from 'lexical';

export const tableCellProcessor = (before: string, content: string, after: string) => {
  return before + content.replace(/\n+$/, '').replaceAll(/\n+/g, '<br />') + after;
};

export const isRemovedTableRowDiff = (node: LexicalNode): boolean =>
  node.getType() === 'table-row-diff' &&
  'getDiffType' in node &&
  typeof node.getDiffType === 'function' &&
  node.getDiffType() === 'remove';

export const getSelectedRange = (selectedIndexes: number[]) => {
  const sortedIndexes = [...selectedIndexes].sort((a, b) => a - b);

  return {
    end: sortedIndexes.at(-1) ?? 0,
    start: sortedIndexes[0] ?? 0,
  };
};

/**
 * Mark the cells of a serialized markdown table row as row headers. A GFM
 * table's first row (the one above the delimiter row) is always its header.
 */
export const markMarkdownHeaderRow = (row: unknown): void => {
  const cells = (row as { children?: unknown } | undefined)?.children;
  if (!Array.isArray(cells)) return;
  for (const cell of cells) {
    if (cell && typeof cell === 'object' && (cell as { type?: unknown }).type === 'tablecell') {
      (cell as { headerState: number }).headerState = TableCellHeaderStates.ROW;
    }
  }
};
