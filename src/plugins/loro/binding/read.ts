// Ported from @haklex/rich-collab-loro (MIT, https://github.com/Innei/haklex).
import {
  $getEditor,
  $getNodeByKey,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $parseSerializedNode,
  ElementNode,
  type LexicalNode,
  type NodeKey,
  type SerializedLexicalNode,
  type TextNode,
} from 'lexical';
import type { LoroTreeNode, TreeID } from 'loro-crdt';

import { transformOffset } from './offset';
import { $updateInPlace } from './reconcile';
import { stable } from './stable';
import {
  type BindingState,
  nodeProps,
  type Props,
  type PullAudit,
  readPropsAndText,
  sameValue,
  STRUCTURAL_PROPS,
} from './state';

// A decorator's importJSON may read `children` as its own content (lobe-editor's code
// block rebuilds its text from them), so only element types get the empty list.
function $parseFromProps(props: Props, text?: string): LexicalNode {
  const klass = $getEditor()._nodes.get(String(props.type))?.klass;
  const isElement = !!klass && klass.prototype instanceof ElementNode;
  return $parseSerializedNode({
    ...STRUCTURAL_PROPS[String(props.type)],
    ...props,
    ...(text === undefined ? {} : { text }),
    ...(isElement ? { children: [] } : {}),
  } as unknown as SerializedLexicalNode);
}

export function createReader(s: BindingState) {
  const { idToKey, link, readBaseline, synced, syncedText, unreadable } = s;

  const applyText = (node: TextNode, next: string) => {
    const previous = node.getTextContent();
    if (previous === next) return;
    const selection = $getSelection();
    const points = $isRangeSelection(selection)
      ? [selection.anchor, selection.focus].filter(
          (point) => point.type === 'text' && point.key === node.getKey(),
        )
      : [];
    const offsets = points.map((point) => transformOffset(previous, next, point.offset));
    node.setTextContent(next);
    points.forEach((point, index) => point.set(node.getKey(), offsets[index]!, 'text'));
  };

  const readNode = (treeNode: LoroTreeNode): LexicalNode => {
    const node = readNodeUnsynced(treeNode);
    const key = node.getKey();
    s.pulledKeys.add(key);
    synced.set(key, nodeProps(node));
    if ($isTextNode(node)) syncedText.set(key, node.getTextContent());
    return node;
  };

  const readNodeUnsynced = (treeNode: LoroTreeNode): LexicalNode => {
    const { props, text } = readPropsAndText(treeNode);
    const key = idToKey.get(treeNode.id);
    const existing = key === undefined ? null : $getNodeByKey(key);
    if (existing && existing.getType() === props.type) {
      if ($isTextNode(existing)) {
        if (!sameValue(nodeProps(existing), props)) {
          existing.updateFromJSON({ ...props, text: existing.getTextContent() } as never);
        }
        applyText(existing, text ?? '');
        return existing;
      }
      const storedKey = stable(props);
      if (readBaseline.get(treeNode.id) === storedKey || sameValue(nodeProps(existing), props)) {
        readBaseline.set(treeNode.id, storedKey);
        return existing;
      }
      if ($updateInPlace(existing, props as never)) {
        readBaseline.set(treeNode.id, storedKey);
        return existing;
      }
      readBaseline.set(treeNode.id, storedKey);
      const replacement = $parseFromProps(props);
      existing.replace(replacement, $isElementNode(existing) && $isElementNode(replacement));
      synced.delete(existing.getKey());
      syncedText.delete(existing.getKey());
      link(replacement.getKey(), treeNode.id);
      return replacement;
    }
    const created = $parseFromProps(props, text);
    if (!$isTextNode(created)) readBaseline.set(treeNode.id, stable(props));
    link(created.getKey(), treeNode.id);
    return created;
  };

  const $positionChild = (
    parent: ElementNode,
    node: LexicalNode,
    prevNode: LexicalNode | null,
    cursor: LexicalNode | null,
  ): { cursor: LexicalNode | null; prevNode: LexicalNode } => {
    if (cursor && cursor.is(node)) {
      return { cursor: node.getNextSibling(), prevNode: node };
    }
    if (prevNode) {
      prevNode.insertAfter(node);
    } else {
      const first = parent.getFirstChild();
      if (first) first.insertBefore(node);
      else parent.append(node);
    }
    return { cursor: node.getNextSibling(), prevNode: node };
  };

  const readChildren = (
    parent: ElementNode,
    children: LoroTreeNode[],
    visited: Set<NodeKey>,
    audit?: PullAudit,
  ) => {
    let prevNode: LexicalNode | null = null;
    let cursor: LexicalNode | null = parent.getFirstChild();
    let count = 0;
    const placed: NodeKey[] = [];
    const parentKey = parent.getKey();
    for (const child of children) {
      let node: LexicalNode;
      try {
        node = readNode(child);
      } catch {
        unreadable.add(child.id);
        continue;
      }
      unreadable.delete(child.id);
      visited.add(node.getKey());
      const nextPos = $positionChild(parent, node, prevNode, cursor);
      prevNode = nextPos.prevNode;
      cursor = nextPos.cursor;
      count += 1;
      placed.push(node.getKey());
      if (audit && $isTextNode(node)) {
        audit.texts.set(node.getKey(), node.getTextContent());
        audit.textParents.set(node.getKey(), parentKey);
      }
      if ($isElementNode(node)) {
        readChildren(node, child.children() ?? [], visited, audit);
      }
    }
    if (audit) {
      audit.parents.set(parentKey, count);
      audit.children.set(parentKey, placed);
    }
  };

  const readNewSubtree = (
    parent: ElementNode,
    children: LoroTreeNode[],
    handledSubtrees: Set<TreeID>,
    mapDirtyIds: Set<TreeID>,
    textOnlyIds: Set<TreeID>,
    audit: PullAudit,
  ) => {
    let prevNode: LexicalNode | null = null;
    let cursor: LexicalNode | null = parent.getFirstChild();
    let count = 0;
    const placed: NodeKey[] = [];
    const parentKey = parent.getKey();
    for (const child of children) {
      let node: LexicalNode;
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
      const nextPos = $positionChild(parent, node, prevNode, cursor);
      prevNode = nextPos.prevNode;
      cursor = nextPos.cursor;
      count += 1;
      placed.push(node.getKey());
      if ($isTextNode(node)) {
        audit.texts.set(node.getKey(), node.getTextContent());
        audit.textParents.set(node.getKey(), parentKey);
      }
      if ($isElementNode(node)) {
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
    audit.parents.set(parentKey, count);
    audit.children.set(parentKey, placed);
  };

  const $collectDescendants = (node: ElementNode, out: LexicalNode[]) => {
    for (const child of node.getChildren()) {
      out.push(child);
      if ($isElementNode(child)) $collectDescendants(child, out);
    }
  };

  return {
    $collectDescendants,
    $positionChild,
    applyText,
    readChildren,
    readNewSubtree,
    readNode,
  };
}
