import { TableNode } from '@lexical/table';
import { type LexicalEditor, type NodeKey, setDOMUnmanaged } from 'lexical';

import {
  createTableLayoutController,
  type TableLayoutController,
  type TableLayoutLabels,
  type TableLayoutOverride,
} from '../layout';

export function registerTableLayout(editor: LexicalEditor, labels: TableLayoutLabels) {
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

  return () => {
    unregister();
    unregisterRoot();
    for (const key of [...controllers.keys()]) detach(key);
  };
}
