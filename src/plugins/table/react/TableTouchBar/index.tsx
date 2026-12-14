'use client';

import {
  $computeTableMapSkipCellCheck,
  $deleteTableRowAtSelection,
  $findTableNode,
  $isTableCellNode,
} from '@lexical/table';
import { $findMatchingParent } from '@lexical/utils';
import { cx } from '@lobehub/ui';
import { $getSelection, $isRangeSelection, type LexicalEditor } from 'lexical';
import {
  BetweenHorizontalStartIcon,
  BetweenVerticalStartIcon,
  type LucideIcon,
  Trash2Icon,
} from 'lucide-react';
import {
  type FC,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { INSERT_TABLE_COLUMN_COMMAND, INSERT_TABLE_ROW_COMMAND } from '../../command';
import { styles } from './style';

export interface TableTouchBarLabels {
  deleteRow: string;
  insertColumn: string;
  insertRow: string;
}

export interface TableTouchBarProps {
  editor: LexicalEditor;
  labels: TableTouchBarLabels;
}

interface Caret {
  column: number;
  row: number;
  table: string;
}

const COARSE_POINTER = '(pointer: coarse)';
const KEYBOARD_GAP = 10;

const readCaret = (editor: LexicalEditor): Caret | null =>
  editor.getEditorState().read(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) return null;
    const cell = $findMatchingParent(selection.anchor.getNode(), $isTableCellNode);
    if (!cell || !$isTableCellNode(cell)) return null;
    const table = $findTableNode(cell);
    if (!table) return null;
    const [, cellMap] = $computeTableMapSkipCellCheck(table, cell, cell);
    if (!cellMap) return null;
    return {
      column: cellMap.startColumn + cell.getColSpan() - 1,
      row: cellMap.startRow + cell.getRowSpan() - 1,
      table: table.getKey(),
    };
  });

const isRootFocused = (editor: LexicalEditor) => {
  const root = editor.getRootElement();
  const active = root?.ownerDocument.activeElement;
  return !!root && !!active && (root === active || root.contains(active));
};

const useCoarsePointer = () => {
  const [coarse, setCoarse] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.(COARSE_POINTER).matches,
  );

  useEffect(() => {
    const query = window.matchMedia?.(COARSE_POINTER);
    if (!query) return;
    const onChange = () => setCoarse(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  return coarse;
};

const useKeyboardInset = (enabled: boolean) => {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!enabled || !viewport) return;
    const sync = () =>
      setInset(Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop));
    sync();
    viewport.addEventListener('resize', sync);
    viewport.addEventListener('scroll', sync);
    return () => {
      viewport.removeEventListener('resize', sync);
      viewport.removeEventListener('scroll', sync);
    };
  }, [enabled]);

  return inset;
};

const keepFocus = (event: ReactPointerEvent) => event.preventDefault();

const CARET_CLEARANCE = 8;

const keepCaretClearOfBar = (editor: LexicalEditor, bar: HTMLElement | null) => {
  if (!bar) return;
  const anchorKey = editor.getEditorState().read(() => {
    const selection = $getSelection();
    return $isRangeSelection(selection) ? selection.anchor.key : null;
  });
  const anchor = anchorKey ? editor.getElementByKey(anchorKey) : null;
  if (!anchor) return;

  const barTop = bar.getBoundingClientRect().top;
  if (anchor.getBoundingClientRect().bottom <= barTop - CARET_CLEARANCE) return;

  const previousMargin = anchor.style.scrollMarginBottom;
  anchor.style.scrollMarginBottom = `${window.innerHeight - barTop + CARET_CLEARANCE}px`;
  anchor.scrollIntoView?.({ block: 'nearest' });
  anchor.style.scrollMarginBottom = previousMargin;
};

const TableTouchBar: FC<TableTouchBarProps> = ({ editor, labels }) => {
  const coarse = useCoarsePointer();
  const [caret, setCaret] = useState<Caret | null>(null);
  const inset = useKeyboardInset(coarse && !!caret);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!caret) return;
    const frame = requestAnimationFrame(() => keepCaretClearOfBar(editor, barRef.current));
    return () => cancelAnimationFrame(frame);
  }, [caret, editor, inset]);

  useEffect(() => {
    if (!coarse) {
      setCaret(null);
      return;
    }
    const refresh = () =>
      setCaret(editor.isEditable() && isRootFocused(editor) ? readCaret(editor) : null);
    refresh();
    const unregisterUpdate = editor.registerUpdateListener(refresh);
    const unregisterEditable = editor.registerEditableListener(refresh);
    const unregisterRoot = editor.registerRootListener((root, prevRoot) => {
      prevRoot?.removeEventListener('focusin', refresh);
      prevRoot?.removeEventListener('focusout', refresh);
      root?.addEventListener('focusin', refresh);
      root?.addEventListener('focusout', refresh);
    });
    return () => {
      unregisterUpdate();
      unregisterEditable();
      unregisterRoot();
    };
  }, [coarse, editor]);

  const insertRow = useCallback(() => {
    if (!caret) return;
    editor.dispatchCommand(INSERT_TABLE_ROW_COMMAND, {
      insertAfter: true,
      rowIndex: caret.row,
      table: caret.table,
    });
  }, [caret, editor]);

  const insertColumn = useCallback(() => {
    if (!caret) return;
    editor.dispatchCommand(INSERT_TABLE_COLUMN_COMMAND, {
      columnIndex: caret.column,
      insertAfter: true,
      table: caret.table,
    });
  }, [caret, editor]);

  const deleteRow = useCallback(() => {
    editor.update(() => {
      $deleteTableRowAtSelection();
    });
  }, [editor]);

  if (!coarse || !caret || typeof document === 'undefined') return null;

  const actions: Array<{ danger?: boolean; icon: LucideIcon; label: string; run: () => void }> = [
    { icon: BetweenHorizontalStartIcon, label: labels.insertRow, run: insertRow },
    { icon: BetweenVerticalStartIcon, label: labels.insertColumn, run: insertColumn },
    { danger: true, icon: Trash2Icon, label: labels.deleteRow, run: deleteRow },
  ];

  return createPortal(
    <div
      className={styles.bar}
      contentEditable={false}
      ref={barRef}
      role="toolbar"
      style={{ bottom: inset + KEYBOARD_GAP }}
    >
      {actions.map(({ danger, icon: Icon, label, run }) => (
        <button
          aria-label={label}
          className={cx(styles.button, danger && styles.danger)}
          key={label}
          onClick={run}
          onPointerDown={keepFocus}
          type="button"
        >
          <Icon size={18} />
          <span className={styles.label}>{label}</span>
        </button>
      ))}
    </div>,
    document.body,
  );
};

export default TableTouchBar;
