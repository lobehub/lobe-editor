// Ported from @haklex/rich-collab-loro (MIT, https://github.com/Innei/haklex).
import {
  $getNodeByKey,
  $getRoot,
  $isElementNode,
  $isTextNode,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
} from 'lexical';
import type { LoroEventBatch, TreeID } from 'loro-crdt';

import { createReader } from './read';
import {
  AGENT_WRITE_TAG,
  type BindingState,
  COLLAB_TAG,
  nodeProps,
  primaryRootOnly,
  type PullAudit,
  sameValue,
  storedProps,
  TEXT_KEY,
  TREE_NAME,
} from './state';

export function createPuller(
  s: BindingState,
  editor: LexicalEditor,
  afterPull?: (pulledKeys: ReadonlySet<NodeKey>) => void,
) {
  const {
    $unlinkLexicalSubtree,
    alive,
    depthOfTree,
    idToKey,
    keyToId,
    link,
    normalizedParentIds,
    synced,
    syncedText,
    tree,
    unlinkId,
    unlinkKey,
    unreadable,
  } = s;
  const { $collectDescendants, $positionChild, applyText, readChildren, readNewSubtree, readNode } =
    createReader(s);

  // A pull applies what the room holds, as a stored load does (setEditorStateAsStored): no
  // transforms, so a reader shows the room's blocks as they are and never writes a local
  // normalisation of them back. @lexical/yjs syncs with skipTransforms for the same reason.
  const tagsFor = (agent: boolean, extraTags: readonly string[]) => [
    COLLAB_TAG,
    ...(agent ? [AGENT_WRITE_TAG] : []),
    ...extraTags,
  ];

  const pullFull = (agent = false, extraTags: readonly string[] = []) => {
    // Inside another update (an undo command) this one joins it and commits later, so the
    // update listener still needs the audit then.
    const nested = editor._updating;
    const audit: PullAudit = {
      children: new Map(),
      parents: new Map(),
      textParents: new Map(),
      texts: new Map(),
    };
    s.activePullAudit = audit;
    editor.update(
      () => {
        const roots = tree.roots();
        const primaryRoot = roots[0];
        if (!primaryRoot) return;
        link('root', primaryRoot.id);
        const rootProps = storedProps(primaryRoot);
        const rootNode = $getRoot();
        if (rootProps.type === 'root' && !sameValue(nodeProps(rootNode), rootProps)) {
          rootNode.updateFromJSON(rootProps as never);
        }
        synced.set('root', nodeProps(rootNode));
        const visited = new Set<NodeKey>(['root']);
        const rootChildren =
          roots.length === 1
            ? (primaryRoot.children() ?? [])
            : roots.flatMap((r) => r.children() ?? []);
        readChildren(rootNode, rootChildren, visited, audit);
        const all: LexicalNode[] = [];
        $collectDescendants(rootNode, all);
        for (const node of all) {
          if (!visited.has(node.getKey())) {
            unlinkKey(node.getKey());
            if (node.isAttached()) node.remove();
          }
        }
        s.initialized = true;
      },
      { discrete: true, skipTransforms: true, tag: tagsFor(agent, extraTags) },
    );
    if (!nested) {
      s.activePullAudit = null;
      const pulled = s.pulledKeys;
      s.pulledKeys = new Set();
      afterPull?.(pulled);
    }
  };

  const pullIncremental = (
    agent: boolean,
    batches: LoroEventBatch[],
    extraTags: readonly string[] = [],
  ) => {
    const nested = editor._updating;
    const roots = tree.roots();
    const rootTreeNode = roots[0];
    if (
      !s.initialized ||
      !primaryRootOnly(roots) ||
      !rootTreeNode ||
      keyToId.get('root') !== rootTreeNode.id
    ) {
      pullFull(agent, extraTags);
      return;
    }

    const dirtyParents = new Set<TreeID>();
    const deletedIds = new Set<TreeID>();
    const mapDirtyIds = new Set<TreeID>();
    const textOnlyIds = new Set<TreeID>();
    let needsFull = false;
    let hasTreeEvent = false;

    for (const batch of batches) {
      for (const event of batch.events) {
        if (event.path[0] !== TREE_NAME) continue;
        hasTreeEvent = true;
        if (event.diff.type === 'tree') {
          for (const item of event.diff.diff) {
            if (item.action === 'create') {
              if (item.parent === undefined) {
                needsFull = true;
                break;
              }
              dirtyParents.add(item.parent);
            } else if (item.action === 'delete') {
              if (item.oldParent === undefined) {
                needsFull = true;
                break;
              }
              dirtyParents.add(item.oldParent);
              deletedIds.add(item.target);
            } else if (item.action === 'move') {
              if (item.parent === undefined || item.oldParent === undefined) {
                needsFull = true;
                break;
              }
              dirtyParents.add(item.oldParent);
              dirtyParents.add(item.parent);
            }
          }
        } else {
          const id = event.path[1] as TreeID | undefined;
          if (id === undefined) {
            needsFull = true;
          } else if (event.diff.type === 'text' && event.path[2] === TEXT_KEY) {
            textOnlyIds.add(id);
          } else {
            mapDirtyIds.add(id);
          }
        }
        if (needsFull) break;
      }
      if (needsFull) break;
    }

    if (!hasTreeEvent) return;
    if (needsFull) {
      pullFull(agent, extraTags);
      return;
    }

    const rootId = rootTreeNode.id;
    const reReadParents = new Set<TreeID>();

    // If any dirty node belongs to a parent previously normalized by Lexical transforms
    // (or lost its Lexical node due to text-node merging), re-read that parent's children.
    if (normalizedParentIds.size > 0) {
      for (const pid of dirtyParents) {
        if (normalizedParentIds.has(pid)) reReadParents.add(pid);
      }
      const promoteIfNormalized = (id: TreeID) => {
        if (!alive(id) || unreadable.has(id)) return;
        const parentId = tree.getNodeByID(id)?.parent()?.id;
        if (parentId !== undefined && normalizedParentIds.has(parentId)) {
          dirtyParents.add(parentId);
          reReadParents.add(parentId);
        }
      };
      for (const id of mapDirtyIds) promoteIfNormalized(id);
      for (const id of textOnlyIds) promoteIfNormalized(id);
    }

    const audit: PullAudit = {
      children: new Map(),
      parents: new Map(),
      textParents: new Map(),
      texts: new Map(),
    };
    s.activePullAudit = audit;

    editor.update(
      () => {
        if (mapDirtyIds.has(rootId)) {
          const rootProps = storedProps(rootTreeNode);
          const rootNode = $getRoot();
          if (rootProps.type === 'root' && !sameValue(nodeProps(rootNode), rootProps)) {
            rootNode.updateFromJSON(rootProps as never);
          }
          synced.set('root', nodeProps(rootNode));
          mapDirtyIds.delete(rootId);
          textOnlyIds.delete(rootId);
        }

        const handledSubtrees = new Set<TreeID>();
        const expectedCounts = new Map<TreeID, number>();

        if (dirtyParents.size > 0) {
          const orderedParents = [...dirtyParents]
            .filter((id) => alive(id))
            .map((id) => ({ depth: depthOfTree(id), id }))
            .sort((a, b) => a.depth - b.depth);

          for (const { id: parentId } of orderedParents) {
            if (handledSubtrees.has(parentId)) continue;
            const parentKey = idToKey.get(parentId);
            if (parentKey === undefined) continue;
            const parentNode = $getNodeByKey(parentKey);
            if (!parentNode || !$isElementNode(parentNode)) continue;
            const parentTreeNode = tree.getNodeByID(parentId);
            if (!parentTreeNode) continue;

            const forceReadChildren = reReadParents.has(parentId);
            let prevNode: LexicalNode | null = null;
            let cursor: LexicalNode | null = parentNode.getFirstChild();
            let count = 0;
            const placed: NodeKey[] = [];

            for (const child of parentTreeNode.children() ?? []) {
              const existingKey = idToKey.get(child.id);
              const existingNode = existingKey === undefined ? null : $getNodeByKey(existingKey);
              let node: LexicalNode;
              let isNew = false;

              if (existingNode) {
                if (forceReadChildren || mapDirtyIds.has(child.id)) {
                  try {
                    node = readNode(child);
                  } catch {
                    unreadable.add(child.id);
                    continue;
                  }
                  mapDirtyIds.delete(child.id);
                  textOnlyIds.delete(child.id);
                } else if (textOnlyIds.has(child.id) && $isTextNode(existingNode)) {
                  const rawText = child.data.get(TEXT_KEY);
                  const nextText = rawText === undefined ? '' : String(rawText);
                  applyText(existingNode, nextText);
                  syncedText.set(existingNode.getKey(), nextText);
                  textOnlyIds.delete(child.id);
                  node = existingNode;
                } else {
                  node = existingNode;
                }
              } else {
                try {
                  node = readNode(child);
                } catch {
                  unreadable.add(child.id);
                  continue;
                }
                unreadable.delete(child.id);
                handledSubtrees.add(child.id);
                mapDirtyIds.delete(child.id);
                textOnlyIds.delete(child.id);
                isNew = true;
              }

              const nextPos = $positionChild(parentNode, node, prevNode, cursor);
              prevNode = nextPos.prevNode;
              cursor = nextPos.cursor;
              count += 1;
              placed.push(node.getKey());

              if ($isTextNode(node) && (isNew || forceReadChildren)) {
                audit.texts.set(node.getKey(), node.getTextContent());
                audit.textParents.set(node.getKey(), parentKey);
              }

              if (isNew && $isElementNode(node)) {
                readNewSubtree(
                  node,
                  child.children() ?? [],
                  handledSubtrees,
                  mapDirtyIds,
                  textOnlyIds,
                  audit,
                );
              }
            }

            expectedCounts.set(parentId, count);
            audit.parents.set(parentKey, count);
            audit.children.set(parentKey, placed);
          }
        }

        for (const id of deletedIds) {
          if (alive(id)) continue;
          const key = idToKey.get(id);
          if (key !== undefined) {
            const node = $getNodeByKey(key);
            if (node && node.isAttached()) {
              $unlinkLexicalSubtree(node);
              node.remove();
            }
          }
          unlinkId(id);
        }

        for (const [parentId, expectedCount] of expectedCounts) {
          const parentKey = idToKey.get(parentId);
          if (parentKey === undefined) continue;
          const parentNode = $getNodeByKey(parentKey);
          if (!parentNode || !$isElementNode(parentNode)) continue;
          if (parentNode.getChildrenSize() <= expectedCount) continue;
          const validIds = new Set(
            (tree.getNodeByID(parentId)?.children() ?? []).map((child) => child.id),
          );
          for (const child of parentNode.getChildren()) {
            const cid = keyToId.get(child.getKey());
            if (cid === undefined || !validIds.has(cid)) {
              $unlinkLexicalSubtree(child);
              if (child.isAttached()) child.remove();
            }
          }
        }

        for (const id of mapDirtyIds) {
          if (handledSubtrees.has(id) || !alive(id)) continue;
          const key = idToKey.get(id);
          if (key === undefined) continue;
          const existing = $getNodeByKey(key);
          if (!existing) continue;
          const treeNode = tree.getNodeByID(id);
          if (!treeNode) continue;
          try {
            const updated = readNode(treeNode);
            if ($isTextNode(updated)) {
              audit.texts.set(updated.getKey(), updated.getTextContent());
              const pk = updated.getParent()?.getKey();
              if (pk) audit.textParents.set(updated.getKey(), pk);
            }
          } catch {
            unreadable.add(id);
          }
          textOnlyIds.delete(id);
        }

        for (const id of textOnlyIds) {
          if (handledSubtrees.has(id) || !alive(id)) continue;
          const key = idToKey.get(id);
          if (key === undefined) continue;
          const existing = $getNodeByKey(key);
          if (!existing) continue;
          const treeNode = tree.getNodeByID(id);
          if (!treeNode) continue;
          if ($isTextNode(existing)) {
            const rawText = treeNode.data.get(TEXT_KEY);
            const nextText = rawText === undefined ? '' : String(rawText);
            applyText(existing, nextText);
            syncedText.set(existing.getKey(), nextText);
            audit.texts.set(existing.getKey(), nextText);
            const pk = existing.getParent()?.getKey();
            if (pk) audit.textParents.set(existing.getKey(), pk);
          } else {
            try {
              readNode(treeNode);
            } catch {
              unreadable.add(id);
            }
          }
        }
      },
      { discrete: true, skipTransforms: true, tag: tagsFor(agent, extraTags) },
    );
    if (!nested) {
      s.activePullAudit = null;
      const pulled = s.pulledKeys;
      s.pulledKeys = new Set();
      afterPull?.(pulled);
    }
  };

  return { pullFull, pullIncremental };
}
