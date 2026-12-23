// Ported from @haklex/rich-collab-loro (MIT, https://github.com/Innei/haklex).
import {
  $isElementNode,
  $isTextNode,
  COLLABORATION_TAG,
  type LexicalNode,
  type NodeKey,
} from 'lexical';
import { isContainer, LoroText, type LoroTree, type LoroTreeNode, type TreeID } from 'loro-crdt';

import { stable } from './stable';

/**
 * Lexical's own collaboration tag, so plugins that already skip remote updates
 * (Markdown shortcuts, footnote sync, history) treat a Loro pull the same way.
 */
export const COLLAB_TAG = COLLABORATION_TAG;
export const AGENT_WRITE_TAG = 'agent-write';
export const TREE_NAME = 'lexical';
export const TEXT_KEY = '#text';

export type Props = Record<string, unknown>;

/** Element props Lexical derives from the element's text; never shared. */
export const LOCAL_KEYS = ['textFormat', 'textStyle'] as const;

/**
 * Props a node derives from where it sits, with the value it takes once detached. The tree
 * already carries them: a list item's `indent` is its nesting depth, and
 * `ListItemNode.setIndent` rebuilds the nesting, so writing or applying it would fight
 * the moves a pull makes.
 */
export const STRUCTURAL_PROPS: Record<string, Readonly<Props>> = { listitem: { indent: 0 } };

function withoutStructural(props: Props): Props {
  const structural = STRUCTURAL_PROPS[String(props.type)];
  if (structural) for (const key of Object.keys(structural)) delete props[key];
  return props;
}

export interface PullAudit {
  /** The children each pulled parent was given, to catch a transform that swapped one. */
  children: Map<NodeKey, NodeKey[]>;
  parents: Map<NodeKey, number>;
  textParents: Map<NodeKey, NodeKey>;
  texts: Map<NodeKey, string>;
}

export function sameValue(a: unknown, b: unknown): boolean {
  return a === b || stable(a) === stable(b);
}

export function nodeProps(node: LexicalNode): Props {
  const { children: _children, ...props } = node.getLatest().exportJSON() as Props;
  if ($isTextNode(node)) delete props.text;
  if ($isElementNode(node)) for (const key of LOCAL_KEYS) delete props[key];
  return withoutStructural(props);
}

// LoroMap.toJSON() on a node's data costs tens of milliseconds a call once a snapshot
// holds ~20k tree nodes (loro-crdt 1.21), which made binding a long document take minutes.
// Reading the keys one by one stays in microseconds; only #text is a container.
function plainData(treeNode: LoroTreeNode): Props {
  const { data } = treeNode;
  const raw: Props = {};
  for (const key of data.keys()) {
    const value = data.get(key);
    raw[key] = isContainer(value)
      ? value instanceof LoroText
        ? value.toString()
        : value.toJSON()
      : value;
  }
  return raw;
}

export function storedProps(treeNode: LoroTreeNode): Props {
  const raw = plainData(treeNode);
  delete raw[TEXT_KEY];
  for (const key of LOCAL_KEYS) delete raw[key];
  return withoutStructural(raw);
}

export function readPropsAndText(treeNode: LoroTreeNode): {
  props: Props;
  text: string | undefined;
} {
  const raw = plainData(treeNode);
  const rawText = raw[TEXT_KEY];
  delete raw[TEXT_KEY];
  for (const key of LOCAL_KEYS) delete raw[key];
  withoutStructural(raw);
  const text = $isTextLike(raw) ? (rawText === undefined ? '' : String(rawText)) : undefined;
  return { props: raw, text };
}

export function $depthOfLexical(node: LexicalNode): number {
  let depth = 0;
  let current = node.getParent();
  while (current !== null) {
    depth += 1;
    current = current.getParent();
  }
  return depth;
}

function $isTextLike(props: Props): boolean {
  return typeof props.format === 'number' && typeof props.detail === 'number' && 'mode' in props;
}

export function primaryRootOnly(roots: LoroTreeNode[]): boolean {
  return roots.length > 0 && roots.slice(1).every((root) => (root.children()?.length ?? 0) === 0);
}

export type BindingState = ReturnType<typeof createBindingState>;

export function createBindingState(tree: LoroTree) {
  const keyToId = new Map<NodeKey, TreeID>();
  const idToKey = new Map<TreeID, NodeKey>();

  const link = (key: NodeKey, id: TreeID) => {
    const previousId = keyToId.get(key);
    if (previousId !== undefined && previousId !== id) idToKey.delete(previousId);
    const previousKey = idToKey.get(id);
    if (previousKey !== undefined && previousKey !== key) keyToId.delete(previousKey);
    keyToId.set(key, id);
    idToKey.set(id, key);
  };

  const alive = (id: TreeID | undefined): id is TreeID =>
    id !== undefined && tree.has(id) && !tree.isNodeDeleted(id);

  // Peers may register different classes for one type (headless vs edit nodes) whose
  // exportJSON disagree; writing only this peer's own prop changes stops them from
  // endlessly overwriting each other's fields.
  const synced = new Map<NodeKey, Props>();
  const syncedText = new Map<NodeKey, string>();
  const readBaseline = new Map<TreeID, string>();
  // Blocks this editor cannot build (a node type it does not register) stay in the
  // document untouched: pushToDoc keeps them in place instead of deleting what the
  // editor never had.
  const unreadable = new Set<TreeID>();

  // Tracks parents whose children were normalized by Lexical's post-update transforms
  // (e.g. merging adjacent same-format TextNodes or dropping empty TextNodes) during a
  // COLLAB_TAG pull, so we neither emit echo ops on import nor lose track of Loro nodes
  // on subsequent remote or local edits.
  const normalizedParentIds = new Set<TreeID>();
  const pendingLocalSyncParents = new Set<NodeKey>();

  const unlinkKey = (key: NodeKey) => {
    const id = keyToId.get(key);
    keyToId.delete(key);
    synced.delete(key);
    syncedText.delete(key);
    if (id !== undefined && idToKey.get(id) === key) {
      idToKey.delete(id);
      if (!alive(id)) {
        readBaseline.delete(id);
        unreadable.delete(id);
      }
    }
  };

  const unlinkId = (id: TreeID) => {
    const key = idToKey.get(id);
    idToKey.delete(id);
    readBaseline.delete(id);
    unreadable.delete(id);
    if (key !== undefined && keyToId.get(key) === id) {
      keyToId.delete(key);
      synced.delete(key);
      syncedText.delete(key);
    }
  };

  const $unlinkLexicalSubtree = (node: LexicalNode) => {
    unlinkKey(node.getKey());
    if ($isElementNode(node)) {
      for (const child of node.getChildren()) $unlinkLexicalSubtree(child);
    }
  };

  const collectLoroSubtreeIds = (treeNode: LoroTreeNode, out: TreeID[]) => {
    out.push(treeNode.id);
    for (const child of treeNode.children() ?? []) collectLoroSubtreeIds(child, out);
  };

  const deleteLoroSubtree = (treeNode: LoroTreeNode) => {
    if (!alive(treeNode.id)) {
      unlinkId(treeNode.id);
      return;
    }
    const ids: TreeID[] = [];
    collectLoroSubtreeIds(treeNode, ids);
    tree.delete(treeNode.id);
    for (const id of ids) unlinkId(id);
  };

  const keepSubtree = (treeNode: LoroTreeNode, visited: Set<TreeID>) => {
    visited.add(treeNode.id);
    for (const child of treeNode.children() ?? []) keepSubtree(child, visited);
  };

  const depthOfTree = (id: TreeID): number => {
    let depth = 0;
    let current = tree.getNodeByID(id)?.parent();
    while (current !== undefined) {
      depth += 1;
      current = current.parent();
    }
    return depth;
  };

  const writeNode = (node: LexicalNode, treeNode: LoroTreeNode, isNew = false) => {
    const data = treeNode.data;
    const key = node.getKey();
    const props = nodeProps(node);
    if (isNew) {
      for (const [propKey, value] of Object.entries(props)) {
        if (value !== undefined) data.set(propKey, value as never);
      }
      synced.set(key, props);
      if ($isTextNode(node)) {
        const next = node.getTextContent();
        const text = data.setContainer(TEXT_KEY, new LoroText());
        if (next.length > 0) text.insert(0, next);
        syncedText.set(key, next);
      } else {
        readBaseline.set(treeNode.id, stable(props));
      }
      return;
    }

    const previous = synced.get(key) ?? {};
    let wrote = false;
    for (const propKey of new Set([...Object.keys(previous), ...Object.keys(props)])) {
      const value = props[propKey];
      if (
        sameValue(previous[propKey], value) &&
        (value === undefined || data.get(propKey) !== undefined)
      ) {
        continue;
      }
      if (value === undefined) {
        if (data.get(propKey) !== undefined) {
          data.delete(propKey);
          wrote = true;
        }
      } else if (!sameValue(data.get(propKey), value)) {
        data.set(propKey, value as never);
        wrote = true;
      }
    }
    synced.set(key, props);
    if (wrote && !$isTextNode(node)) {
      readBaseline.set(treeNode.id, stable(storedProps(treeNode)));
    }
    if ($isTextNode(node)) {
      const next = node.getTextContent();
      if (syncedText.get(key) !== next) {
        const text = data.getOrCreateContainer(TEXT_KEY, new LoroText());
        if (text.toString() !== next) text.update(next);
        syncedText.set(key, next);
      }
    }
  };

  return {
    $unlinkLexicalSubtree,
    activePullAudit: null as PullAudit | null,
    alive,
    deleteLoroSubtree,
    depthOfTree,
    idToKey,
    initialized: false,
    keepSubtree,
    keyToId,
    link,
    normalizedParentIds,
    pendingLocalSyncParents,
    /** Nodes the current pull created or re-read from Loro data. */
    pulledKeys: new Set<NodeKey>(),
    readBaseline,
    synced,
    syncedText,
    tree,
    unlinkId,
    unlinkKey,
    unreadable,
    writeNode,
  };
}
