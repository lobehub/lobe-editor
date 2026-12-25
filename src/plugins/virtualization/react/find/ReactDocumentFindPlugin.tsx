'use client';

import { $getRoot, type LexicalEditor } from 'lexical';
import {
  type CSSProperties,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';

import { useLexicalComposerContext } from '@/editor-kernel/react/react-context';

import { $blockIdOf } from '../../core/document';
import { scrollContainerOf } from '../../find/dom';
import { useDocumentFind } from '../../find/use-document-find';
import { getBlockLocator } from '../../locator/registry';
import DocumentFindBar from './DocumentFindBar';
import { isFindShortcut, ownsFindShortcut } from './keys';

export interface ReactDocumentFindPluginProps {
  /**
   * The element the document scrolls in. Mod+F pressed inside it, or with nothing on the page
   * focused, opens the find bar, which floats over its top-right corner. Default: the nearest
   * scrolling ancestor of the document's mounted blocks, else the page.
   */
  container?: RefObject<HTMLElement | null>;
  /** Room kept clear at the top/bottom of the container (sticky headers, bottom bars); the bar sits below the top one. Default { top: 0, bottom: 0 }. */
  inset?: { bottom: number; top: number };
  /** Debounce before a typed query is searched, ms. Default 150. */
  settleMs?: number;
  /** Take Mod+F (Cmd+F on Apple platforms, Ctrl+F elsewhere). Default true. */
  shortcut?: boolean;
}

const GAP = 8;
const EDGE = 16;

/** The scroll container of the first mounted block of `editor`'s document. */
function defaultContainer(editor: LexicalEditor | null): HTMLElement | null {
  const locator = getBlockLocator(editor);
  if (!editor || !locator) return null;
  const ids = editor.getEditorState().read(() => $getRoot().getChildren().map($blockIdOf));
  for (const id of ids) {
    const element = locator.element(id);
    if (element) return scrollContainerOf(element);
  }
  return null;
}

/** Where the bar floats: the top-right corner of the container's visible box, below its top inset. */
function barPosition(container: HTMLElement | null, insetTop: number): CSSProperties {
  if (!container) return { insetBlockStart: GAP + insetTop, insetInlineEnd: EDGE };
  const box = container.getBoundingClientRect();
  return {
    insetBlockStart: Math.max(box.top, 0) + GAP + insetTop,
    insetInlineEnd: Math.max(window.innerWidth - box.right, 0) + EDGE,
  };
}

/**
 * Find in the document with its own bar, replacing the browser's find, which cannot see the blocks
 * a virtualized surface has not mounted. Matches are counted over the whole document state and
 * moving to one reveals its block (see `createDocumentFind`). Works on the standard surface too,
 * with `ReactBlockLocatorPlugin`. Closing keeps the query for the next Mod+F, as browsers do.
 */
export function ReactDocumentFindPlugin({
  container,
  inset,
  settleMs,
  shortcut = true,
}: ReactDocumentFindPluginProps) {
  const [kernel] = useLexicalComposerContext();
  const subscribeInit = useCallback(
    (listener: () => void) => {
      kernel.on('initialized', listener);
      return () => {
        kernel.off('initialized', listener);
      };
    },
    [kernel],
  );
  const readLexical = () => kernel.getLexicalEditor() ?? null;
  const editor = useSyncExternalStore(subscribeInit, readLexical, readLexical);

  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [focusRequest, setFocusRequest] = useState(0);
  const [position, setPosition] = useState<CSSProperties>({});
  const barRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  /** Where the focus was when the bar opened, to give it back on close. */
  const returnFocus = useRef<HTMLElement | null>(null);

  const find = useDocumentFind(editor, open, { inset, settleMs });
  const setQuery = find?.setQuery;
  // A new find (each open) starts from the query kept since the last one.
  useEffect(() => {
    setQuery?.(valueRef.current);
  }, [setQuery]);

  const resolveContainer = useCallback(
    () => container?.current ?? defaultContainer(editor),
    [container, editor],
  );

  useEffect(() => {
    if (!shortcut) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isFindShortcut(event)) return;
      if (!ownsFindShortcut(event.target, resolveContainer(), barRef.current)) return;
      event.preventDefault();
      event.stopPropagation();
      const active = document.activeElement;
      if (active instanceof HTMLElement && !barRef.current?.contains(active))
        returnFocus.current = active;
      setOpen(true);
      setFocusRequest((request) => request + 1);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [shortcut, resolveContainer]);

  const insetTop = inset?.top ?? 0;
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => setPosition(barPosition(resolveContainer(), insetTop));
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, resolveContainer, insetTop]);

  const close = useCallback(() => {
    setOpen(false);
    const target = returnFocus.current;
    returnFocus.current = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }, []);

  const change = useCallback(
    (next: string) => {
      setValue(next);
      setQuery?.(next);
    },
    [setQuery],
  );

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <DocumentFindBar
      current={find?.current ?? -1}
      focusRequest={focusRequest}
      onChange={change}
      onClose={close}
      onStep={(by) => find?.move(by)}
      ref={barRef}
      style={position}
      total={find?.total ?? 0}
      value={value}
    />,
    document.body,
  );
}

ReactDocumentFindPlugin.displayName = 'ReactDocumentFindPlugin';
