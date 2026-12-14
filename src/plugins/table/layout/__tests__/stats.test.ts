import { describe, expect, it } from 'vitest';

import { isNumericText, readTableStats } from '../stats';

const build = (html: string) => {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host.querySelector('table')!;
};

describe('isNumericText', () => {
  it.each(['41.2%', '14.6 分', '$1,200', '3.2k', '-5', '18420', '30,115'])('accepts %s', (v) => {
    expect(isNumericText(v)).toBe(true);
  });

  it.each(['TypeScript', '支持', '2026-12-15', '1.2.3', 'v1', '', 'Q3 2026'])('rejects %s', (v) => {
    expect(isNumericText(v)).toBe(false);
  });
});

describe('readTableStats', () => {
  it('reads a fluid table with a header row', () => {
    const table = build(`<table data-lobe-table-fluid="true">
      <colgroup><col><col><col></colgroup>
      <tr><th>方案</th><th>  语言 </th><th>热更新</th></tr>
      <tr><td>React Native</td><td>TypeScript</td><td>支持</td></tr>
      <tr><td>Flutter</td><td>Dart</td><td>不支持</td></tr>
    </table>`);

    expect(readTableStats(table)).toEqual({
      colCount: 3,
      colWidths: null,
      hasHeaderRow: true,
      hasLabelRow: true,
      hasMergedCells: false,
      headerLabels: ['方案', '语言', '热更新'],
      numericRatio: 0,
      rowCount: 2,
    });
  });

  it('reads saved widths from the colgroup', () => {
    const table = build(`<table>
      <colgroup><col style="width: 120px"><col style="width: 200px"></colgroup>
      <tr><td>a</td><td>b</td></tr>
    </table>`);

    const stats = readTableStats(table);
    expect(stats.colWidths).toEqual([120, 200]);
    expect(stats.hasHeaderRow).toBe(false);
    expect(stats.hasLabelRow).toBe(false);
    expect(stats.headerLabels).toEqual([]);
    expect(stats.rowCount).toBe(1);
  });

  it('uses the first row as labels for Markdown tables without header cells', () => {
    const table = build(`<table>
      <tr><td>方案</td><td>语言</td></tr>
      <tr><td>Flutter</td><td>Dart</td></tr>
    </table>`);

    const stats = readTableStats(table);
    expect(stats.hasHeaderRow).toBe(false);
    expect(stats.hasLabelRow).toBe(true);
    expect(stats.headerLabels).toEqual(['方案', '语言']);
    expect(stats.rowCount).toBe(1);
  });

  it('treats a colgroup without widths as fluid', () => {
    const table = build(
      `<table><colgroup><col><col></colgroup><tr><td>a</td><td>b</td></tr></table>`,
    );
    expect(readTableStats(table).colWidths).toBeNull();
  });

  it('detects merged cells', () => {
    const table = build(`<table>
      <tr><th>a</th><th>b</th></tr>
      <tr><td colspan="2">x</td></tr>
    </table>`);

    const stats = readTableStats(table);
    expect(stats.hasMergedCells).toBe(true);
    expect(stats.colCount).toBe(2);
  });

  it('computes the numeric ratio over body cells after the first column', () => {
    const table = build(`<table>
      <tr><th>月份</th><th>活跃</th><th>备注</th></tr>
      <tr><td>1 月</td><td>18,420</td><td>平稳</td></tr>
      <tr><td>2 月</td><td>19,105</td><td>41.2%</td></tr>
      <tr><td>3 月</td><td></td><td>上升</td></tr>
    </table>`);

    expect(readTableStats(table).numericRatio).toBeCloseTo(3 / 5);
  });
});
