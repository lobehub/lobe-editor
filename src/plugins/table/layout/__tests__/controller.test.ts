import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTableLayoutController, type TableLayoutController } from '../controller';

type ROCallback = (entries: Array<{ contentRect: { width: number } }>) => void;
const observers: Array<{ callback: ROCallback; disconnected: boolean; targets: Element[] }> = [];

class FakeResizeObserver {
  record: (typeof observers)[number];
  constructor(callback: ROCallback) {
    this.record = { callback, disconnected: false, targets: [] };
    observers.push(this.record);
  }
  disconnect() {
    this.record.disconnected = true;
  }
  observe(target: Element) {
    this.record.targets.push(target);
  }
  unobserve() {}
}

const resize = (width: number) => {
  for (const observer of observers) {
    if (!observer.disconnected) observer.callback([{ contentRect: { width } }]);
  }
};

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

const mount = (rows = 3) => {
  const wrapper = document.createElement('div');
  wrapper.className = 'editor_table_scrollable_wrapper';
  const body = Array.from(
    { length: rows },
    (_, i) => `<tr><td>Row ${i}</td><td>TypeScript</td><td>原生组件</td><td>支持</td></tr>`,
  ).join('');
  wrapper.innerHTML = `<div class="lobe-editor-table-scroll-wrapper"><table class="editor_table" data-lobe-table-fluid="true">
    <colgroup><col><col><col><col></colgroup>
    <tr><th>方案</th><th>语言</th><th>渲染方式</th><th>热更新</th></tr>${body}</table></div>`;
  document.body.append(wrapper);
  return wrapper;
};

describe('createTableLayoutController', () => {
  let controller: TableLayoutController | undefined;
  const original = globalThis.ResizeObserver;

  beforeEach(() => {
    observers.length = 0;
    globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    controller?.destroy();
    controller = undefined;
    document.body.innerHTML = '';
    globalThis.ResizeObserver = original;
  });

  it('starts as a table before any width is known', () => {
    const wrapper = mount();
    controller = createTableLayoutController(wrapper);
    expect(wrapper.dataset.lobeTableLayout).toBe('table');
    expect(wrapper.dataset.lobeTableAuto).toBe('table');
  });

  it('switches to a list in a narrow container and labels body cells', () => {
    const wrapper = mount();
    controller = createTableLayoutController(wrapper);
    resize(360);

    expect(wrapper.dataset.lobeTableLayout).toBe('list');
    expect(wrapper.dataset.lobeTableAuto).toBe('list');
    expect(wrapper.style.getPropertyValue('--lobe-table-min-width')).toBe('480px');
    const cells = [...wrapper.querySelectorAll('tr:nth-child(3) td')] as HTMLElement[];
    expect(cells.map((cell) => cell.dataset.lobeTableLabel)).toEqual([
      '方案',
      '语言',
      '渲染方式',
      '热更新',
    ]);

    resize(800);
    expect(wrapper.dataset.lobeTableLayout).toBe('table');
  });

  it('updates labels when header text changes', async () => {
    const wrapper = mount();
    controller = createTableLayoutController(wrapper);
    resize(360);

    wrapper.querySelectorAll('th')[1].textContent = 'Language';
    await Promise.resolve();
    await nextFrame();

    const cell = wrapper.querySelector('tr:nth-child(2) td:nth-child(2)') as HTMLElement;
    expect(cell.dataset.lobeTableLabel).toBe('Language');
  });

  it('lets the reader override the automatic layout through the toggle', () => {
    const wrapper = mount();
    const changes: Array<string | null> = [];
    controller = createTableLayoutController(wrapper, {
      labels: { list: 'List view', table: 'Table view' },
      onOverrideChange: (override) => changes.push(override),
    });
    resize(360);

    const toggle = wrapper.querySelector('.lobe-editor-table-layout-toggle') as HTMLElement;
    expect(toggle.getAttribute('contenteditable')).toBe('false');
    const tableButton = toggle.querySelector('[data-layout="table"]') as HTMLButtonElement;
    const listButton = toggle.querySelector('[data-layout="list"]') as HTMLButtonElement;
    expect(tableButton.getAttribute('aria-label')).toBe('Table view');
    expect(listButton.getAttribute('aria-pressed')).toBe('true');

    tableButton.click();
    expect(wrapper.dataset.lobeTableLayout).toBe('pinned');
    expect(wrapper.dataset.lobeTableAuto).toBe('list');
    expect(tableButton.getAttribute('aria-pressed')).toBe('true');
    expect(changes).toEqual(['table']);

    listButton.click();
    expect(wrapper.dataset.lobeTableLayout).toBe('list');
  });

  it('ignores the override once the table fits again', () => {
    const wrapper = mount();
    controller = createTableLayoutController(wrapper, { override: 'list' });
    resize(800);
    expect(wrapper.dataset.lobeTableLayout).toBe('table');
  });

  it('pins long numeric tables', () => {
    const wrapper = mount(0);
    const table = wrapper.querySelector('table')!;
    for (let i = 0; i < 8; i++) {
      const row = table.insertRow();
      row.innerHTML = `<td>${i + 1} 月</td><td>18,420</td><td>41.2%</td><td>96,310</td>`;
    }
    controller = createTableLayoutController(wrapper);
    resize(360);
    expect(wrapper.dataset.lobeTableLayout).toBe('pinned');
  });

  it('puts the toggle in a given host', () => {
    const wrapper = mount();
    const host = document.createElement('span');
    wrapper.append(host);
    controller = createTableLayoutController(wrapper, { toggleHost: host });
    expect(host.querySelector('.lobe-editor-table-layout-toggle')).not.toBeNull();
  });

  it('cleans up on destroy', () => {
    const wrapper = mount();
    controller = createTableLayoutController(wrapper);
    resize(360);
    controller.destroy();
    controller = undefined;

    expect(observers.every((observer) => observer.disconnected)).toBe(true);
    expect(wrapper.querySelector('.lobe-editor-table-layout-toggle')).toBeNull();
    expect(wrapper.dataset.lobeTableLayout).toBeUndefined();
  });
});
