import { createDOMRange, createRectsFromDOMRange } from '@lexical/selection';
import { $isLineBreakNode, getRootOwnerDocument, setDOMStyleObject } from 'lexical';

import { getBlockLocator } from '@/plugins/virtualization/locator/registry';

import type { LoroUserState } from '../plugin/awareness';
import { decodePosition } from '../plugin/utils/positions';
import type { LoroCursor, LoroPluginState } from '../service';

type CursorSelection = NonNullable<LoroCursor['selection']>;

interface CollaborationTheme {
  cursor?: string;
  cursorName?: string;
  selection?: string;
  selectionBg?: string;
}

function destroySelection(container: HTMLElement | null, selection: CursorSelection) {
  if (!container) return;
  if (selection.caret.parentNode === container) container.removeChild(selection.caret);
  for (const rect of selection.selections) {
    if (rect.parentNode === container) container.removeChild(rect);
  }
}

function createCursorSelection(
  state: LoroPluginState,
  cursor: LoroCursor,
  anchor: { key: string; offset: number },
  focus: { key: string; offset: number },
  theme: CollaborationTheme,
): CursorSelection {
  const ownerDocument = getRootOwnerDocument(
    state.editor.getRootElement() ?? getBlockLocator(state.editor)?.container ?? null,
  );
  const caret = ownerDocument.createElement('span');
  if (theme.cursor) {
    caret.className = theme.cursor;
    setDOMStyleObject(caret.style, {
      '--lexical-cursor-color': cursor.color,
      'bottom': '0',
      'position': 'absolute',
      'right': '-1px',
      'top': '0',
    });
  } else {
    setDOMStyleObject(caret.style, {
      'background-color': cursor.color,
      'bottom': '0',
      'position': 'absolute',
      'right': '-1px',
      'top': '0',
      'width': '1px',
      'z-index': '10',
    });
  }
  const name = ownerDocument.createElement('span');
  name.textContent = cursor.name;
  if (theme.cursorName) {
    name.className = theme.cursorName;
  } else {
    setDOMStyleObject(name.style, {
      'background-color': cursor.color,
      'color': '#fff',
      'font-family': 'Arial',
      'font-size': '12px',
      'font-weight': 'bold',
      'left': '-2px',
      'line-height': '12px',
      'padding': '2px',
      'position': 'absolute',
      'top': '-16px',
      'white-space': 'nowrap',
    });
  }
  caret.appendChild(name);
  return { anchor, caret, color: cursor.color, focus, name, selections: [] };
}

function updateCursor(
  state: LoroPluginState,
  container: HTMLElement,
  cursor: LoroCursor,
  nextSelection: CursorSelection | null,
  theme: CollaborationTheme,
) {
  const { editor } = state;
  // A virtualized document has no root: its blocks render in islands the locator finds.
  const locator = getBlockLocator(editor);
  const virtual = locator?.virtual === true;
  const rootElement = virtual ? locator.container : editor.getRootElement();
  const offsetParent = container.offsetParent;
  if (!rootElement || !offsetParent) return;
  const ownerDocument = getRootOwnerDocument(rootElement);
  const containerRect = offsetParent.getBoundingClientRect();

  const previous = cursor.selection;
  if (nextSelection === null) {
    if (previous) destroySelection(container, previous);
    cursor.selection = null;
    return;
  }
  cursor.selection = nextSelection;

  const { anchor, caret, color, focus, selections } = nextSelection;
  const nodeMap = editor.getEditorState()._nodeMap;
  const anchorNode = nodeMap.get(anchor.key);
  const focusNode = nodeMap.get(focus.key);
  if (!anchorNode || !focusNode) return;

  let rects: DOMRect[];
  if (virtual) {
    // Painted in the island that renders the points; a block scrolled out of the window has no
    // caret until it mounts again (the overlay is re-placed every frame).
    const rendered = locator.domRange(anchor, focus) ?? locator.domRange(focus);
    rects = rendered ? createRectsFromDOMRange(rendered.editor, rendered.range) : [];
  } else if (anchorNode === focusNode && $isLineBreakNode(anchorNode)) {
    const element = editor.getElementByKey(anchor.key);
    rects = element ? [element.getBoundingClientRect()] : [];
  } else {
    const range = createDOMRange(editor, anchorNode, anchor.offset, focusNode, focus.offset);
    if (!range) return;
    rects = createRectsFromDOMRange(editor, range);
  }

  for (const [index, rect] of rects.entries()) {
    let element = selections[index];
    if (!element) {
      element = ownerDocument.createElement('span');
      selections[index] = element;
      const background = ownerDocument.createElement('span');
      if (theme.selectionBg) background.className = theme.selectionBg;
      element.appendChild(background);
      container.appendChild(element);
    }
    const position = {
      'height': `${rect.height}px`,
      'left': `${rect.left - containerRect.left}px`,
      'pointer-events': 'none',
      'position': 'absolute',
      'top': `${rect.top - containerRect.top}px`,
      'width': `${rect.width}px`,
    };
    if (theme.selection) {
      element.className = theme.selection;
      setDOMStyleObject(element.style, { ...position, '--lexical-cursor-color': color });
      setDOMStyleObject((element.firstChild as HTMLElement).style, {
        height: '100%',
        left: '0',
        position: 'absolute',
        top: '0',
        width: '100%',
      });
    } else {
      setDOMStyleObject(element.style, position);
      setDOMStyleObject((element.firstChild as HTMLElement).style, {
        ...position,
        'background-color': color,
        'left': '0',
        'opacity': '0.3',
        'top': '0',
        'z-index': '5',
      });
    }
  }
  for (let index = selections.length - 1; index >= rects.length; index--) {
    const element = selections[index];
    if (element.parentNode === container) container.removeChild(element);
    selections.pop();
  }

  // The caret sits at the end of the last rect, as @lexical/yjs places it.
  const last = selections.at(-1);
  if (last && caret.parentNode !== last) last.appendChild(caret);
}

/**
 * Render remote carets and selections from Loro presence, with the same DOM and styles
 * as @lexical/yjs's `syncCursorPositions` (its rect fallback): a 1px caret with a name
 * label, translucent selection rects, and the `theme.collaboration` classes when set.
 */
export function syncLoroCursorPositions(state: LoroPluginState, container: HTMLElement | null) {
  const { awareness, binding, cursors, editor } = state;
  if (!binding || !container) return;
  const theme = ((editor._config.theme as Record<string, unknown>).collaboration ??
    {}) as CollaborationTheme;
  const visited = new Set<string>();

  for (const [clientId, userState] of awareness.getStates()) {
    if (clientId === awareness.clientId) continue;
    visited.add(clientId);
    const { color, focusing, name } = userState as LoroUserState;
    let cursor = cursors.get(clientId);
    if (!cursor) {
      cursor = { color, name, selection: null };
      cursors.set(clientId, cursor);
    } else if (cursor.name !== name || cursor.color !== color) {
      if (cursor.selection) destroySelection(container, cursor.selection);
      cursor.name = name;
      cursor.color = color;
      cursor.selection = null;
    }

    let selection: CursorSelection | null = null;
    if (focusing) {
      const anchor = decodePosition(binding, userState.anchorPos);
      const focus = decodePosition(binding, userState.focusPos);
      if (anchor && focus) {
        selection = cursor.selection;
        if (selection) {
          selection.anchor = { key: anchor.key, offset: anchor.offset };
          selection.focus = { key: focus.key, offset: focus.offset };
        } else {
          selection = createCursorSelection(state, cursor, anchor, focus, theme);
        }
      }
    }
    updateCursor(state, container, cursor, selection, theme);
  }

  for (const [clientId, cursor] of cursors) {
    if (visited.has(clientId)) continue;
    if (cursor.selection) destroySelection(container, cursor.selection);
    cursors.delete(clientId);
  }
}
