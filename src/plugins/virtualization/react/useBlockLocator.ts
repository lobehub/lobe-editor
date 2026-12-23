import type { LexicalEditor } from 'lexical';
import { useCallback, useSyncExternalStore } from 'react';

import { type BlockLocator, getBlockLocator, watchBlockLocator } from '../locator/registry';

/** The block locator of the surface rendering the document editor `editor`; re-renders when it changes. */
export function useBlockLocator(editor: LexicalEditor | null | undefined): BlockLocator | null {
  const subscribe = useCallback(
    (listener: () => void) => (editor ? watchBlockLocator(editor, listener) : () => {}),
    [editor],
  );
  const read = () => getBlockLocator(editor);
  return useSyncExternalStore(subscribe, read, read);
}
