'use client';

import type { LexicalEditor } from 'lexical';
import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { useLexicalComposerContext } from '@/editor-kernel/react/react-context';

import { registerBlockLocator } from '../locator/registry';
import { createStandardBlockLocator } from '../locator/standard-locator';

/**
 * Installs a block locator for an editor that renders the whole document itself (the standard
 * `ReactPlainText` surface), so find, TOC and anchors use one API on both surfaces.
 */
export function ReactBlockLocatorPlugin() {
  const [editor] = useLexicalComposerContext();
  const subscribe = useCallback(
    (listener: () => void) => {
      editor.on('initialized', listener);
      return () => {
        editor.off('initialized', listener);
      };
    },
    [editor],
  );
  const read = (): LexicalEditor | null => editor.getLexicalEditor();
  const lexical = useSyncExternalStore(subscribe, read, read);
  useEffect(() => {
    if (!lexical) return;
    const locator = createStandardBlockLocator(lexical);
    const unregister = registerBlockLocator(lexical, locator);
    return () => {
      unregister();
      locator.dispose();
    };
  }, [lexical]);
  return null;
}
