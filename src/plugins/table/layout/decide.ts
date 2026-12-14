export type TableLayout = 'table' | 'list' | 'pinned';

export interface TableStats {
  colCount: number;
  colWidths: number[] | null;
  hasHeaderRow: boolean;
  hasLabelRow: boolean;
  hasMergedCells: boolean;
  headerLabels: string[];
  numericRatio: number;
  rowCount: number;
}

export const LIST_MAX_CONTAINER_WIDTH = 640;
export const MIN_FLUID_COLUMN_WIDTH = 120;
export const NUMERIC_RATIO = 0.5;
export const NUMERIC_MIN_ROWS = 6;

export function getRequiredTableWidth(stats: TableStats): number {
  if (stats.colWidths?.length) {
    return stats.colWidths.reduce((sum, width) => sum + width, 0);
  }
  return stats.colCount * MIN_FLUID_COLUMN_WIDTH;
}

export function decideTableLayout(stats: TableStats, containerWidth: number): TableLayout {
  if (containerWidth <= 0 || containerWidth >= LIST_MAX_CONTAINER_WIDTH) {
    return 'table';
  }
  if (getRequiredTableWidth(stats) <= containerWidth) {
    return 'table';
  }
  if (stats.hasMergedCells) {
    return 'pinned';
  }
  if (stats.numericRatio > NUMERIC_RATIO && stats.rowCount > NUMERIC_MIN_ROWS) {
    return 'pinned';
  }
  return 'list';
}
