// Ported from @haklex/rich-collab-loro (MIT, https://github.com/Innei/haklex).
import {
  $getNodeByKey,
  $getRoot,
  $isElementNode,
  type EditorState,
  type ElementNode,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
} from 'lexical';
import type { LoroDoc, LoroTreeNode, TreeID } from 'loro-crdt';

import { $depthOfLexical, type BindingState, primaryRootOnly } from './state';

interface PrevNodeMeta {
  next: NodeKey | null;
  node: LexicalNode;
  parent: NodeKey | null;
  prev: NodeKey | null;
  size: number;
}

export function createPusher(
  s: BindingState,
  editor: LexicalEditor,
  doc: LoroDoc,
  getCommitMessage: () => string | undefined,
  getCommitOrigin: () => string | undefined = () => undefined,
) {
  const commit = () => {
    const origin = getCommitOrigin();
    doc.commit({ message: getCommitMessage(), ...(origin === undefined ? {} : { origin }) });
  };
  const {
    alive,
    deleteLoroSubtree,
    idToKey,
    keepSubtree,
    keyToId,
    link,
    normalizedParentIds,
    pendingLocalSyncParents,
    syncedText,
    tree,
    unlinkId,
    unlinkKey,
    unreadable,
    writeNode,
  } = s;

  const createSubtreeChildren = (
    parent: ElementNode,
    parentId: TreeID,
    createdSubtrees: Set<NodeKey>,
  ) => {
    let index = 0;
    for (const child of parent.getChildren()) {
      const childKey = child.getKey();
      const existing = keyToId.get(childKey);
      if (alive(existing)) {
        tree.move(existing, parentId, index);
        writeNode(child, tree.getNodeByID(existing)!);
      } else {
        const created = tree.createNode(parentId, index);
        link(childKey, created.id);
        createdSubtrees.add(childKey);
        writeNode(child, created, true);
        if ($isElementNode(child)) createSubtreeChildren(child, created.id, createdSubtrees);
      }
      index += 1;
    }
  };

  const writeChildren = (
    parent: ElementNode,
    parentId: TreeID,
    visited: Set<TreeID>,
    existingLoroChildren?: LoroTreeNode[],
  ) => {
    const children = parent.getChildren();
    const editorIds = new Set<TreeID>();
    for (const child of children) {
      const cid = keyToId.get(child.getKey());
      if (cid !== undefined) editorIds.add(cid);
    }
    const directLoroChildren = tree.getNodeByID(parentId)?.children() ?? [];
    const scanChildren = existingLoroChildren ?? directLoroChildren;
    const liveLoroOrder: TreeID[] = directLoroChildren.map((c) => c.id);

    const keptAfter = new Map<TreeID | null, TreeID[]>();
    if (unreadable.size > 0) {
      let anchor: TreeID | null = null;
      for (const sibling of scanChildren) {
        if (unreadable.has(sibling.id)) {
          const list = keptAfter.get(anchor);
          if (list) list.push(sibling.id);
          else keptAfter.set(anchor, [sibling.id]);
          keepSubtree(sibling, visited);
        } else if (editorIds.has(sibling.id)) {
          anchor = sibling.id;
        }
      }
    }

    let index = 0;
    const place = (id: TreeID) => {
      if (liveLoroOrder[index] !== id) {
        tree.move(id, parentId, index);
        const oldIdx = liveLoroOrder.indexOf(id);
        if (oldIdx !== -1) liveLoroOrder.splice(oldIdx, 1);
        liveLoroOrder.splice(index, 0, id);
      }
      index += 1;
    };

    keptAfter.get(null)?.forEach(place);
    for (const child of children) {
      let id = keyToId.get(child.getKey());
      let isNew = false;
      let childTreeNode: LoroTreeNode;
      if (alive(id)) {
        place(id);
        childTreeNode = tree.getNodeByID(id)!;
      } else {
        childTreeNode = tree.createNode(parentId, index);
        id = childTreeNode.id;
        link(child.getKey(), id);
        liveLoroOrder.splice(index, 0, id);
        index += 1;
        isNew = true;
      }
      visited.add(id);
      writeNode(child, childTreeNode, isNew);
      if ($isElementNode(child)) {
        writeChildren(child, id, visited, isNew ? [] : undefined);
      }
      keptAfter.get(id)?.forEach(place);
    }
  };

  const $pushFullInRead = () => {
    const roots = tree.roots();
    let rootId = roots[0]?.id;
    if (!alive(rootId)) {
      rootId = tree.createNode().id;
    }
    link('root', rootId);
    const visited = new Set<TreeID>(roots.map((root) => root.id).concat(rootId));
    const rootNode = $getRoot();
    writeNode(rootNode, tree.getNodeByID(rootId)!);
    const allRootChildren = roots.length > 1 ? roots.flatMap((r) => r.children() ?? []) : undefined;
    writeChildren(rootNode, rootId, visited, allRootChildren);
    for (const treeNode of tree.nodes()) {
      if (!visited.has(treeNode.id) && alive(treeNode.id)) {
        tree.delete(treeNode.id);
        unlinkId(treeNode.id);
      }
    }
    normalizedParentIds.clear();
    pendingLocalSyncParents.clear();
    s.initialized = true;
  };

  const pushFull = () => {
    editor.getEditorState().read($pushFullInRead);
    commit();
  };

  const $syncDirectChildren = (
    parent: ElementNode,
    parentId: TreeID,
    createdSubtrees: Set<NodeKey>,
    staleCandidates: LoroTreeNode[],
  ) => {
    const children = parent.getChildren();
    const editorIds = new Set<TreeID>();
    for (const child of children) {
      const cid = keyToId.get(child.getKey());
      if (alive(cid)) editorIds.add(cid);
    }

    const directLoroChildren = tree.getNodeByID(parentId)?.children() ?? [];
    const keptAfter = new Map<TreeID | null, TreeID[]>();
    const liveLoroOrder: TreeID[] = [];
    let anchor: TreeID | null = null;

    for (const sibling of directLoroChildren) {
      if (unreadable.has(sibling.id)) {
        const list = keptAfter.get(anchor);
        if (list) list.push(sibling.id);
        else keptAfter.set(anchor, [sibling.id]);
        liveLoroOrder.push(sibling.id);
      } else if (editorIds.has(sibling.id)) {
        anchor = sibling.id;
        liveLoroOrder.push(sibling.id);
      } else {
        // Deleted only after every dirty parent is synced, so descendants that moved
        // into a new block keep their Loro ids (and concurrent remote edits to them).
        staleCandidates.push(sibling);
        liveLoroOrder.push(sibling.id);
      }
    }

    let index = 0;
    const place = (id: TreeID) => {
      if (liveLoroOrder[index] !== id) {
        tree.move(id, parentId, index);
        const oldIdx = liveLoroOrder.indexOf(id);
        if (oldIdx !== -1) liveLoroOrder.splice(oldIdx, 1);
        liveLoroOrder.splice(index, 0, id);
      }
      index += 1;
    };

    keptAfter.get(null)?.forEach(place);
    for (const child of children) {
      const childKey = child.getKey();
      let id = keyToId.get(childKey);
      if (alive(id)) {
        place(id);
      } else {
        const created = tree.createNode(parentId, index);
        id = created.id;
        link(childKey, id);
        liveLoroOrder.splice(index, 0, id);
        index += 1;
        createdSubtrees.add(childKey);
        writeNode(child, created, true);
        if ($isElementNode(child)) {
          createSubtreeChildren(child, id, createdSubtrees);
        }
      }
      keptAfter.get(id)?.forEach(place);
    }
  };

  const pushIncremental = (
    dirtyElements: Map<NodeKey, boolean>,
    dirtyLeaves: Set<NodeKey>,
    prevEditorState: EditorState,
  ) => {
    const roots = tree.roots();
    if (!s.initialized || !primaryRootOnly(roots) || !alive(keyToId.get('root'))) {
      pushFull();
      return;
    }

    const prevMeta = new Map<NodeKey, PrevNodeMeta>();
    prevEditorState.read(() => {
      for (const key of dirtyElements.keys()) {
        const node = $getNodeByKey(key);
        if (!node) continue;
        prevMeta.set(key, {
          next: node.getNextSibling()?.getKey() ?? null,
          node,
          parent: node.getParent()?.getKey() ?? null,
          prev: node.getPreviousSibling()?.getKey() ?? null,
          size: $isElementNode(node) ? node.getChildrenSize() : -1,
        });
      }
      for (const key of dirtyLeaves) {
        const node = $getNodeByKey(key);
        if (!node) continue;
        prevMeta.set(key, {
          next: node.getNextSibling()?.getKey() ?? null,
          node,
          parent: node.getParent()?.getKey() ?? null,
          prev: node.getPreviousSibling()?.getKey() ?? null,
          size: -1,
        });
      }
    });

    editor.getEditorState().read(() => {
      const structurallyDirtyParents = new Set<NodeKey>();
      const nodesToWrite = new Set<NodeKey>();
      const deletedKeys = new Set<NodeKey>();

      for (const [key, intentionallyDirty] of dirtyElements) {
        const curr = $getNodeByKey(key);
        const prev = prevMeta.get(key);
        if (!curr) {
          if (prev) {
            deletedKeys.add(key);
            if (prev.parent) structurallyDirtyParents.add(prev.parent);
          }
          continue;
        }
        if (!prev) {
          nodesToWrite.add(key);
          structurallyDirtyParents.add(key);
          const p = curr.getParent()?.getKey();
          if (p) structurallyDirtyParents.add(p);
          continue;
        }
        // A later transform pass re-marks an element as a mere parent of dirty children, so the
        // flag can be false even though this update changed the element's own props.
        if (intentionallyDirty || curr !== prev.node) nodesToWrite.add(key);
        if (key !== 'root') {
          const currParent = curr.getParent()?.getKey() ?? null;
          const currPrev = curr.getPreviousSibling()?.getKey() ?? null;
          const currNext = curr.getNextSibling()?.getKey() ?? null;
          if (currParent !== prev.parent || currPrev !== prev.prev || currNext !== prev.next) {
            if (prev.parent) structurallyDirtyParents.add(prev.parent);
            if (currParent) structurallyDirtyParents.add(currParent);
          }
        }
        if ($isElementNode(curr) && curr.getChildrenSize() !== prev.size) {
          structurallyDirtyParents.add(key);
        }
      }

      for (const key of dirtyLeaves) {
        const curr = $getNodeByKey(key);
        const prev = prevMeta.get(key);
        if (!curr) {
          if (prev) {
            deletedKeys.add(key);
            if (prev.parent) structurallyDirtyParents.add(prev.parent);
          }
          continue;
        }
        nodesToWrite.add(key);
        if (!prev) {
          const p = curr.getParent()?.getKey();
          if (p) structurallyDirtyParents.add(p);
        } else {
          const currParent = curr.getParent()?.getKey() ?? null;
          const currPrev = curr.getPreviousSibling()?.getKey() ?? null;
          const currNext = curr.getNextSibling()?.getKey() ?? null;
          if (currParent !== prev.parent || currPrev !== prev.prev || currNext !== prev.next) {
            if (prev.parent) structurallyDirtyParents.add(prev.parent);
            if (currParent) structurallyDirtyParents.add(currParent);
          }
        }
      }

      if (pendingLocalSyncParents.size > 0) {
        for (const parentKey of pendingLocalSyncParents) {
          const parentNode = $getNodeByKey(parentKey);
          if (!parentNode || !$isElementNode(parentNode)) continue;
          structurallyDirtyParents.add(parentKey);
          for (const child of parentNode.getChildren()) {
            const childKey = child.getKey();
            nodesToWrite.add(childKey);
            syncedText.delete(childKey);
          }
          const parentId = keyToId.get(parentKey);
          if (parentId !== undefined) normalizedParentIds.delete(parentId);
        }
        pendingLocalSyncParents.clear();
      }

      if (structurallyDirtyParents.size === 0 && deletedKeys.size === 0) {
        for (const key of nodesToWrite) {
          const node = $getNodeByKey(key);
          if (!node) continue;
          const id = keyToId.get(key);
          if (!alive(id)) {
            $pushFullInRead();
            return;
          }
          writeNode(node, tree.getNodeByID(id)!);
        }
        return;
      }

      const createdSubtrees = new Set<NodeKey>();
      const staleCandidates: LoroTreeNode[] = [];
      const orderedParents = [...structurallyDirtyParents]
        .map((key) => {
          const node = $getNodeByKey(key);
          return node && $isElementNode(node) ? { depth: $depthOfLexical(node), key, node } : null;
        })
        .filter(
          (entry): entry is { depth: number; key: NodeKey; node: ElementNode } => entry !== null,
        )
        .sort((a, b) => a.depth - b.depth);

      for (const { key, node } of orderedParents) {
        if (createdSubtrees.has(key)) continue;
        const parentId = keyToId.get(key);
        if (!alive(parentId)) {
          $pushFullInRead();
          return;
        }
        $syncDirectChildren(node, parentId, createdSubtrees, staleCandidates);
      }

      for (const staleNode of staleCandidates) {
        if (!alive(staleNode.id)) continue;
        const key = idToKey.get(staleNode.id);
        if (key !== undefined && $getNodeByKey(key) !== null) continue;
        deleteLoroSubtree(staleNode);
      }

      for (const key of deletedKeys) {
        if ($getNodeByKey(key) !== null) continue;
        const id = keyToId.get(key);
        if (alive(id)) {
          deleteLoroSubtree(tree.getNodeByID(id)!);
        } else {
          unlinkKey(key);
        }
      }

      for (const key of nodesToWrite) {
        if (createdSubtrees.has(key)) continue;
        const node = $getNodeByKey(key);
        if (!node) continue;
        const id = keyToId.get(key);
        if (!alive(id)) {
          $pushFullInRead();
          return;
        }
        writeNode(node, tree.getNodeByID(id)!);
      }
    });

    commit();
  };

  return { pushFull, pushIncremental };
}
