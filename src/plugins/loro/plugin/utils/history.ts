import {
  $createRangeSelection,
  $getNodeByKey,
  $getSelection,
  $isRangeSelection,
  $setSelection,
  CAN_REDO_COMMAND,
  CAN_UNDO_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  type LexicalEditor,
  REDO_COMMAND,
  UNDO_COMMAND,
} from 'lexical';
import { UndoManager } from 'loro-crdt';

import type { LoroBinding } from '../../binding';
import type { LoroUndoOptions } from '../types';
import { decodePosition, encodePosition, type LexicalPoint } from './positions';

/** Commits whose origin starts with this are not undo steps (bootstrap, id repair). */
export const LORO_LOCAL_ORIGIN_PREFIX = 'lobe-editor:';

export interface LoroHistory {
  dispose: () => void;
  undoManager: UndoManager;
}

/**
 * Undo and redo on Loro's UndoManager: only this peer's own edits are undone, and a
 * remote edit made since stays. Each step remembers the selection before it as Loro
 * cursors, so undo puts the caret back where the edit started even after remote edits.
 */
export function registerLoroHistory(
  editor: LexicalEditor,
  binding: LoroBinding,
  options: LoroUndoOptions = {},
): LoroHistory {
  // The selection as of the last committed update: the one an edit started from.
  let selectionBefore: { anchor: LexicalPoint; focus: LexicalPoint } | null = null;
  let restore: { anchor: LexicalPoint; focus: LexicalPoint } | null = null;

  const undoManager = new UndoManager(binding.doc, {
    excludeOriginPrefixes: [LORO_LOCAL_ORIGIN_PREFIX],
    maxUndoSteps: options.maxUndoSteps ?? 100,
    mergeInterval: options.mergeInterval ?? 500,
    onPop: (_isUndo, { value }) => {
      restore = decodeSelection(binding, value);
    },
    onPush: () => ({ cursors: [], value: encodeSelection(binding, selectionBefore) as never }),
  });

  let canUndo = false;
  let canRedo = false;
  const reportStacks = () => {
    const nextUndo = undoManager.canUndo();
    const nextRedo = undoManager.canRedo();
    if (nextUndo !== canUndo) {
      canUndo = nextUndo;
      editor.dispatchCommand(CAN_UNDO_COMMAND, nextUndo);
    }
    if (nextRedo !== canRedo) {
      canRedo = nextRedo;
      editor.dispatchCommand(CAN_REDO_COMMAND, nextRedo);
    }
  };

  const unregisterUpdate = editor.registerUpdateListener(({ editorState }) => {
    selectionBefore = editorState.read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return null;
      return {
        anchor: { ...pointOf(selection.anchor) },
        focus: { ...pointOf(selection.focus) },
      };
    });
    reportStacks();
  });

  const step = (run: () => boolean) => {
    restore = null;
    // The binding pulls the step's changes inside this command's update.
    run();
    const target = restore as { anchor: LexicalPoint; focus: LexicalPoint } | null;
    restore = null;
    if (target && $getNodeByKey(target.anchor.key) && $getNodeByKey(target.focus.key)) {
      const selection = $createRangeSelection();
      selection.anchor.set(target.anchor.key, target.anchor.offset, target.anchor.type);
      selection.focus.set(target.focus.key, target.focus.offset, target.focus.type);
      $setSelection(selection);
    }
    return true;
  };

  const unregisterUndo = editor.registerCommand(
    UNDO_COMMAND,
    () => step(() => undoManager.undo()),
    COMMAND_PRIORITY_CRITICAL,
  );
  const unregisterRedo = editor.registerCommand(
    REDO_COMMAND,
    () => step(() => undoManager.redo()),
    COMMAND_PRIORITY_CRITICAL,
  );

  return {
    dispose: () => {
      unregisterUpdate();
      unregisterUndo();
      unregisterRedo();
      undoManager.free();
    },
    undoManager,
  };
}

function pointOf(point: { key: string; offset: number; type: 'element' | 'text' }): LexicalPoint {
  return { key: point.key, offset: point.offset, type: point.type };
}

function encodeSelection(
  binding: LoroBinding,
  selection: { anchor: LexicalPoint; focus: LexicalPoint } | null,
) {
  if (!selection) return null;
  const anchor = encodePosition(binding, selection.anchor);
  const focus = encodePosition(binding, selection.focus);
  return anchor && focus ? { anchor, focus } : null;
}

function decodeSelection(binding: LoroBinding, value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const { anchor, focus } = value as { anchor?: unknown; focus?: unknown };
  const anchorPoint = decodePosition(binding, anchor);
  const focusPoint = decodePosition(binding, focus);
  return anchorPoint && focusPoint ? { anchor: anchorPoint, focus: focusPoint } : null;
}
