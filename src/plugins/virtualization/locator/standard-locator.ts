import { $getRoot, type LexicalEditor } from 'lexical';

import { $blockIdOf } from '../core/document';
import { createPointApi } from './points';
import type { BlockLocator } from './registry';

/**
 * Block addressing over an editor that renders the whole document in its own root: every block is
 * mounted, located by its `$.properties.nodeId` (else its key).
 */
export function createStandardBlockLocator(editor: LexicalEditor): BlockLocator & {
  dispose: () => void;
} {
  const listeners = new Set<() => void>();
  const keyOf = (blockId: string) =>
    editor.getEditorState().read(() => {
      for (const node of $getRoot().getChildren())
        if ($blockIdOf(node) === blockId) return node.getKey();
      return null;
    });
  const element = (blockId: string) => {
    const key = keyOf(blockId);
    return key ? editor.getElementByKey(key) : null;
  };
  const stopUpdates = editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
    if (dirtyElements.size || dirtyLeaves.size) listeners.forEach((listener) => listener());
  });
  let observer: ResizeObserver | undefined;
  const stopRoot = editor.registerRootListener((root) => {
    observer?.disconnect();
    observer = undefined;
    if (root && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => listeners.forEach((listener) => listener()));
      observer.observe(root);
    }
  });
  const points = createPointApi(editor, keyOf, (blockId) => {
    const key = keyOf(blockId);
    if (!key || !editor.getElementByKey(key)) return null;
    const position = editor.getEditorState().read(() =>
      $getRoot()
        .getChildren()
        .findIndex((node) => node.getKey() === key),
    );
    return position < 0 ? null : { editor, position };
  });
  return {
    ...points,
    get container() {
      return editor.getRootElement();
    },
    dispose() {
      stopUpdates();
      stopRoot();
      observer?.disconnect();
      listeners.clear();
    },
    editorOf: (blockId) => (element(blockId) ? editor : null),
    element,
    clientTop: (blockId) => element(blockId)?.getBoundingClientRect().top ?? null,
    offset(blockId) {
      const target = element(blockId);
      const root = editor.getRootElement();
      if (!target || !root) return null;
      return target.getBoundingClientRect().top - root.getBoundingClientRect().top;
    },
    async reveal(blockId, options) {
      const target = element(blockId);
      if (!target) return null;
      target.scrollIntoView({ behavior: options?.behavior, block: options?.block ?? 'start' });
      return target;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    virtual: false,
  };
}
