import type { LexicalEditor } from 'lexical';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import {
  createDocumentFind,
  type DocumentFind,
  type DocumentFindOptions,
  type DocumentFindSnapshot,
} from './create-document-find';

const subscribeNone = () => () => {};
const readNone = () => null;

/**
 * React binding: creates/disposes a DocumentFind for `editor` while `active`; returns its snapshot
 * plus setQuery/move, or null when inactive or no editor. Changing an option value starts a new find.
 */
export function useDocumentFind(
  editor: LexicalEditor | null,
  active: boolean,
  options?: DocumentFindOptions,
): (DocumentFindSnapshot & Pick<DocumentFind, 'setQuery' | 'move'>) | null {
  const [find, setFind] = useState<DocumentFind | null>(null);
  // Options by value, so an inline object does not start a new find on every render.
  const all = options?.highlights?.all;
  const current = options?.highlights?.current;
  const settleMs = options?.settleMs;
  const top = options?.inset?.top;
  const bottom = options?.inset?.bottom;
  useEffect(() => {
    if (!editor || !active) return;
    const created = createDocumentFind(editor, {
      highlights: all !== undefined && current !== undefined ? { all, current } : undefined,
      settleMs,
      inset: top !== undefined && bottom !== undefined ? { top, bottom } : undefined,
    });
    setFind(created);
    return () => {
      created.dispose();
      setFind(null);
    };
  }, [editor, active, all, current, settleMs, top, bottom]);
  const snapshot = useSyncExternalStore(
    find ? find.subscribe : subscribeNone,
    find ? find.getSnapshot : readNone,
    find ? find.getSnapshot : readNone,
  );
  return useMemo(
    () =>
      find && snapshot && editor && active
        ? { ...snapshot, setQuery: find.setQuery, move: find.move }
        : null,
    [find, snapshot, editor, active],
  );
}
