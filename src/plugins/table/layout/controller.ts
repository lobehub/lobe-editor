import { decideTableLayout, getRequiredTableWidth, type TableLayout } from './decide';
import { readTableStats } from './stats';

export type TableLayoutOverride = 'list' | 'table';

export interface TableLayoutLabels {
  list: string;
  table: string;
}

export interface TableLayoutControllerOptions {
  labels?: TableLayoutLabels;
  onOverrideChange?: (override: TableLayoutOverride | null) => void;
  onToggleCreated?: (toggle: HTMLElement) => void;
  override?: TableLayoutOverride | null;
  toggleHost?: HTMLElement;
}

export interface TableLayoutState {
  auto: TableLayout;
  layout: TableLayout;
  override: TableLayoutOverride | null;
}

export interface TableLayoutController {
  destroy: () => void;
  getState: () => TableLayoutState;
  setOverride: (override: TableLayoutOverride | null) => void;
  update: () => void;
}

const MIN_WIDTH_VAR = '--lobe-table-min-width';

const DEFAULT_LABELS: TableLayoutLabels = { list: 'List view', table: 'Table view' };

const ICONS: Record<TableLayoutOverride, string> = {
  list: '<path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/>',
  table:
    '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M12 3v18"/>',
};

const svg = (paths: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

export function resolveTableLayout(
  auto: TableLayout,
  override: TableLayoutOverride | null,
): TableLayout {
  if (auto === 'table' || !override) return auto;
  return override === 'list' ? 'list' : 'pinned';
}

function syncCellLabels(table: HTMLTableElement, headerLabels: string[]) {
  const rows = [...table.rows];
  const bodyRows = headerLabels.length > 0 ? rows.slice(1) : rows;
  for (const row of bodyRows) {
    let column = 0;
    for (const cell of row.cells) {
      const label = headerLabels[column];
      if (label === undefined) {
        if (cell.dataset.lobeTableLabel !== undefined) delete cell.dataset.lobeTableLabel;
      } else if (cell.dataset.lobeTableLabel !== label) {
        cell.dataset.lobeTableLabel = label;
      }
      column += cell.colSpan;
    }
  }
}

function createToggle(labels: TableLayoutLabels, onPick: (override: TableLayoutOverride) => void) {
  const toggle = document.createElement('div');
  toggle.className = 'lobe-editor-table-layout-toggle';
  toggle.setAttribute('contenteditable', 'false');
  toggle.setAttribute('role', 'group');
  for (const layout of ['table', 'list'] as const) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.layout = layout;
    button.setAttribute('aria-label', labels[layout]);
    button.title = labels[layout];
    button.innerHTML = svg(ICONS[layout]);
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      onPick(layout);
    });
    toggle.append(button);
  }
  return toggle;
}

export function createTableLayoutController(
  wrapper: HTMLElement,
  options: TableLayoutControllerOptions = {},
): TableLayoutController {
  let override = options.override ?? null;
  let width = -1;
  let frame: number | null = null;
  let state: TableLayoutState = { auto: 'table', layout: 'table', override };
  let hasLabelRow = false;

  const toggle = createToggle(options.labels ?? DEFAULT_LABELS, (picked) => setOverride(picked));
  (options.toggleHost ?? wrapper).append(toggle);
  options.onToggleCreated?.(toggle);

  const getTable = () => wrapper.querySelector<HTMLTableElement>('table');

  const render = () => {
    wrapper.dataset.lobeTableAuto = state.auto;
    if (hasLabelRow) wrapper.dataset.lobeTableLabelRow = 'true';
    else delete wrapper.dataset.lobeTableLabelRow;
    wrapper.dataset.lobeTableLayout = state.layout;
    for (const button of toggle.querySelectorAll<HTMLButtonElement>('button')) {
      const pressed =
        button.dataset.layout === 'list' ? state.layout === 'list' : state.layout !== 'list';
      button.setAttribute('aria-pressed', String(pressed));
    }
  };

  const update = () => {
    const table = getTable();
    if (!table) return;
    const stats = readTableStats(table);
    syncCellLabels(table, stats.headerLabels);
    hasLabelRow = stats.hasLabelRow;
    wrapper.style.setProperty(MIN_WIDTH_VAR, `${getRequiredTableWidth(stats)}px`);
    const containerWidth = width >= 0 ? width : wrapper.clientWidth;
    const auto = decideTableLayout(stats, containerWidth);
    state = { auto, layout: resolveTableLayout(auto, override), override };
    render();
  };

  function setOverride(next: TableLayoutOverride | null) {
    if (next === override) return;
    override = next;
    state = { ...state, layout: resolveTableLayout(state.auto, override), override };
    render();
    options.onOverrideChange?.(override);
  }

  const scheduleUpdate = () => {
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      update();
    });
  };

  const resizeObserver =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver((entries) => {
          const entry = entries.at(-1);
          if (!entry) return;
          const nextWidth = Math.round(entry.contentRect.width);
          if (nextWidth === width) return;
          width = nextWidth;
          update();
        });
  resizeObserver?.observe(wrapper);

  const mutationObserver = new MutationObserver(scheduleUpdate);
  const table = getTable();
  if (table) {
    mutationObserver.observe(table, {
      attributeFilter: ['style', 'colspan', 'rowspan', 'data-lobe-table-fluid'],
      characterData: true,
      childList: true,
      subtree: true,
    });
  }

  update();

  return {
    destroy: () => {
      resizeObserver?.disconnect();
      mutationObserver.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
      toggle.remove();
      delete wrapper.dataset.lobeTableAuto;
      delete wrapper.dataset.lobeTableLayout;
      delete wrapper.dataset.lobeTableLabelRow;
      wrapper.style.removeProperty(MIN_WIDTH_VAR);
    },
    getState: () => state,
    setOverride,
    update,
  };
}
