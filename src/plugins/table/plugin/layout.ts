import { $findTableNode, $isTableCellNode, $isTableRowNode, TableNode } from '@lexical/table';
import { $findMatchingParent } from '@lexical/utils';
import {
  $getSelection,
  $isRangeSelection,
  COMMAND_PRIORITY_HIGH,
  type CommandListener,
  type CommandListenerPriority,
  getDOMSelection,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_UP_COMMAND,
  type LexicalCommand,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  type PointType,
  setDOMUnmanaged,
} from 'lexical';

import {
  createTableLayoutController,
  type TableLayoutController,
  type TableLayoutLabels,
  type TableLayoutOverride,
} from '../layout';

type ArrowDirection = 'down' | 'up';

type RegisterCommand = <P>(
  command: LexicalCommand<P>,
  listener: CommandListener<P>,
  priority: CommandListenerPriority,
) => () => void;

function isCaretOnEdgeLine(
  editor: LexicalEditor,
  cell: LexicalNode,
  anchor: PointType,
  direction: ArrowDirection,
) {
  const anchorDOM = editor.getElementByKey(anchor.key);
  if (!anchorDOM) return false;

  let caretRect: DOMRect;
  if (anchor.type === 'element') {
    caretRect = anchorDOM.getBoundingClientRect();
  } else {
    const domSelection = getDOMSelection(editor._window);
    if (!domSelection || domSelection.rangeCount === 0) return false;
    caretRect = domSelection.getRangeAt(0).getBoundingClientRect();
  }

  if (!$isTableCellNode(cell)) return false;
  const edgeChild = direction === 'up' ? cell.getFirstChild() : cell.getLastChild();
  const edgeDOM = edgeChild && editor.getElementByKey(edgeChild.getKey());
  if (!edgeDOM) return false;
  const edgeRect = edgeDOM.getBoundingClientRect();

  return direction === 'up'
    ? edgeRect.top > caretRect.top - caretRect.height
    : caretRect.bottom + caretRect.height > edgeRect.bottom;
}

function $getListNeighborCell(cell: LexicalNode, direction: ArrowDirection) {
  const sibling = direction === 'down' ? cell.getNextSibling() : cell.getPreviousSibling();
  if (sibling) return sibling;
  const row = cell.getParent();
  if (!$isTableRowNode(row)) return null;
  const nextRow = direction === 'down' ? row.getNextSibling() : row.getPreviousSibling();
  if (!$isTableRowNode(nextRow)) return null;
  return direction === 'down' ? nextRow.getFirstChild() : nextRow.getLastChild();
}

export function $handleListLayoutArrow(
  editor: LexicalEditor,
  event: KeyboardEvent | null,
  direction: ArrowDirection,
): boolean {
  if (event && (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey)) return false;

  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;

  const cell = $findMatchingParent(selection.anchor.getNode(), $isTableCellNode);
  if (!$isTableCellNode(cell)) return false;
  const table = $findTableNode(cell);
  if (!table) return false;
  if (editor.getElementByKey(table.getKey())?.dataset.lobeTableLayout !== 'list') return false;
  if (!isCaretOnEdgeLine(editor, cell, selection.anchor, direction)) return false;

  const target = $getListNeighborCell(cell, direction);
  if (!$isTableCellNode(target)) return false;

  event?.preventDefault();
  if (direction === 'down') target.selectStart();
  else target.selectEnd();
  return true;
}

export function registerTableLayout(
  editor: LexicalEditor,
  labels: TableLayoutLabels,
  registerCommand: RegisterCommand = (command, listener, priority) =>
    editor.registerCommand(command, listener, priority),
) {
  const controllers = new Map<
    NodeKey,
    { controller: TableLayoutController; element: HTMLElement }
  >();
  const overrides = new Map<NodeKey, TableLayoutOverride | null>();

  const detach = (key: NodeKey) => {
    controllers.get(key)?.controller.destroy();
    controllers.delete(key);
  };

  const attach = (key: NodeKey) => {
    const element = editor.getElementByKey(key);
    const current = controllers.get(key);
    if (current && current.element === element) {
      current.controller.update();
      return;
    }
    detach(key);
    if (!element) return;

    const controller = createTableLayoutController(element, {
      labels,
      onOverrideChange: (override) => overrides.set(key, override),
      onToggleCreated: (toggle) => setDOMUnmanaged(toggle),
      override: overrides.get(key) ?? null,
    });
    controllers.set(key, { controller, element });
  };

  const unregister = editor.registerMutationListener(
    TableNode,
    (mutations) => {
      for (const [key, mutation] of mutations) {
        if (mutation === 'destroyed') {
          detach(key);
          overrides.delete(key);
        } else {
          attach(key);
        }
      }
    },
    { skipInitialization: false },
  );

  const unregisterRoot = editor.registerRootListener((rootElement) => {
    if (rootElement) return;
    for (const key of [...controllers.keys()]) detach(key);
  });

  const unregisterArrowDown = registerCommand(
    KEY_ARROW_DOWN_COMMAND,
    (event) => $handleListLayoutArrow(editor, event, 'down'),
    COMMAND_PRIORITY_HIGH,
  );
  const unregisterArrowUp = registerCommand(
    KEY_ARROW_UP_COMMAND,
    (event) => $handleListLayoutArrow(editor, event, 'up'),
    COMMAND_PRIORITY_HIGH,
  );

  return () => {
    unregister();
    unregisterRoot();
    unregisterArrowDown();
    unregisterArrowUp();
    for (const key of [...controllers.keys()]) detach(key);
  };
}
