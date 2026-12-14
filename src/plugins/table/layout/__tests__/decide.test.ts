import { describe, expect, it } from 'vitest';

import { decideTableLayout, type TableStats } from '../decide';

const stats = (patch: Partial<TableStats> = {}): TableStats => ({
  colCount: 5,
  colWidths: null,
  hasHeaderRow: true,
  hasLabelRow: true,
  hasMergedCells: false,
  headerLabels: ['a', 'b', 'c', 'd', 'e'],
  numericRatio: 0,
  rowCount: 4,
  ...patch,
});

describe('decideTableLayout', () => {
  it('keeps a table in wide containers even when it overflows', () => {
    expect(decideTableLayout(stats({ colWidths: [750] }), 700)).toBe('table');
    expect(decideTableLayout(stats({ colCount: 8 }), 640)).toBe('table');
  });

  it('keeps a fluid table that fits at 120px per column', () => {
    expect(decideTableLayout(stats({ colCount: 3 }), 360)).toBe('table');
  });

  it('switches a fluid table that does not fit to a list', () => {
    expect(decideTableLayout(stats({ colCount: 4 }), 360)).toBe('list');
  });

  it('uses saved widths instead of the fluid minimum', () => {
    expect(decideTableLayout(stats({ colCount: 4, colWidths: [80, 80, 80, 80] }), 360)).toBe(
      'table',
    );
    expect(decideTableLayout(stats({ colCount: 2, colWidths: [200, 200] }), 360)).toBe('list');
  });

  it('pins tables with merged cells instead of listing them', () => {
    expect(decideTableLayout(stats({ hasMergedCells: true }), 360)).toBe('pinned');
  });

  it('pins long numeric tables', () => {
    expect(decideTableLayout(stats({ numericRatio: 0.8, rowCount: 12 }), 360)).toBe('pinned');
  });

  it('lists numeric tables with few rows', () => {
    expect(decideTableLayout(stats({ numericRatio: 0.8, rowCount: 6 }), 360)).toBe('list');
  });

  it('lists long tables that are mostly text', () => {
    expect(decideTableLayout(stats({ numericRatio: 0.5, rowCount: 12 }), 360)).toBe('list');
  });

  it('keeps a table when the container has no width yet', () => {
    expect(decideTableLayout(stats(), 0)).toBe('table');
  });
});
