// Ported from @haklex/rich-collab-loro (MIT, https://github.com/Innei/haklex).
import {
  $getRoot,
  $isElementNode,
  $isTextNode,
  $parseSerializedNode,
  type ElementNode,
  type LexicalNode,
  type SerializedEditorState,
  type SerializedLexicalNode,
} from 'lexical';
import type { LoroDoc } from 'loro-crdt';

import {
  $getNodeId,
  $setNodeId,
  inheritMissingSerializedNodeIds,
  isValidContentNodeId,
} from '@/plugins/common/node/node-id';

import { stable } from './stable';
import { LOCAL_KEYS, STRUCTURAL_PROPS } from './state';

export { LOCAL_KEYS } from './state';

export type Json = SerializedLexicalNode & {
  $?: { properties?: { nodeId?: string } };
  children?: Json[];
  text?: string;
};

export type Frontiers = ReturnType<LoroDoc['frontiers']>;

const DERIVED_KEYS: Record<string, string[]> = { listitem: ['indent', 'value'] };

function withoutDerived(json: Json): Record<string, unknown> {
  const { children: _children, text: _text, ...rest } = json;
  for (const key of LOCAL_KEYS) delete (rest as Record<string, unknown>)[key];
  for (const key of DERIVED_KEYS[json.type] ?? []) delete (rest as Record<string, unknown>)[key];
  return rest;
}

function shallow(json: Json): string {
  return stable(withoutDerived(json));
}

function $serialize(node: LexicalNode): Json {
  const json = node.getLatest().exportJSON() as Json;
  if ($isElementNode(node)) json.children = node.getChildren().map($serialize);
  return json;
}

export function lcs(a: string[], b: string[]): Array<[number, number]> {
  const aLen = a.length;
  const bLen = b.length;
  const minLen = Math.min(aLen, bLen);

  let prefix = 0;
  while (prefix < minLen && a[prefix] === b[prefix]) prefix++;

  let suffix = 0;
  const maxSuffix = minLen - prefix;
  while (suffix < maxSuffix && a[aLen - 1 - suffix] === b[bLen - 1 - suffix]) suffix++;

  const pairs: Array<[number, number]> = [];
  for (let k = 0; k < prefix; k++) pairs.push([k, k]);

  const m = aLen - prefix - suffix;
  const n = bLen - prefix - suffix;
  if (m > 0 && n > 0) {
    const cols = n + 1;
    const table = new Int32Array((m + 1) * cols);
    for (let i = m - 1; i >= 0; i--) {
      const ai = a[prefix + i];
      const row = i * cols;
      const nextRow = (i + 1) * cols;
      for (let j = n - 1; j >= 0; j--) {
        table[row + j] =
          ai === b[prefix + j]
            ? table[nextRow + j + 1] + 1
            : Math.max(table[nextRow + j], table[row + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (a[prefix + i] === b[prefix + j]) {
        pairs.push([prefix + i, prefix + j]);
        i++;
        j++;
      } else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) {
        i++;
      } else {
        j++;
      }
    }
  }

  for (let k = 0; k < suffix; k++) {
    pairs.push([aLen - suffix + k, bLen - suffix + k]);
  }
  return pairs;
}

// Replacing a node deletes its Loro tree node, and with it any child a peer
// inserted concurrently; update in place whenever the node class can absorb the change.
export function $updateInPlace(node: LexicalNode, target: Json): boolean {
  const props = withoutDerived(target);
  // Structural props keep the node's own value, so updateFromJSON leaves the nesting alone.
  const structural = STRUCTURAL_PROPS[target.type];
  const derived = DERIVED_KEYS[target.type];
  if (structural || derived) {
    const own = node.getLatest().exportJSON() as unknown as Record<string, unknown>;
    // A derived prop the target carries is applied (a pull or a load brings what its writer
    // derived, and no transform derives it again here); one it leaves out keeps the node's.
    for (const key of derived ?? []) {
      const value = (target as Record<string, unknown>)[key];
      props[key] = value === undefined ? own[key] : value;
    }
    for (const key of Object.keys(structural ?? {})) props[key] = own[key];
  }
  const updated = node.updateFromJSON(props as never);
  return shallow(updated.exportJSON() as Json) === shallow(target);
}

function $update(node: LexicalNode, current: Json, target: Json): LexicalNode {
  if ($isTextNode(node)) {
    if (shallow(current) !== shallow(target)) {
      node.updateFromJSON({ ...target, text: node.getTextContent() } as never);
    }
    if (node.getTextContent() !== target.text) node.setTextContent(target.text ?? '');
    return node;
  }
  if ($isElementNode(node)) {
    let element: ElementNode = node;
    if (shallow(current) !== shallow(target) && !$updateInPlace(node, target)) {
      const replacement = $parse({ ...target, children: [] } as Json);
      if (!$isElementNode(replacement)) return node;
      node.replace(replacement, true);
      element = replacement;
    }
    $reconcileChildren(element, target.children ?? []);
    return element;
  }
  if (stable(current) === stable(target) || $updateInPlace(node, target)) return node;
  const replacement = $parse(target);
  node.replace(replacement);
  return replacement;
}

const contentKeys = new WeakMap<Json, string>();

function contentOf(json: Json): unknown {
  const { children, ...rest } = json as Json & Record<string, unknown>;
  delete rest.id;
  for (const key of LOCAL_KEYS) delete rest[key];
  for (const key of DERIVED_KEYS[json.type] ?? []) delete rest[key];
  const properties = rest.$?.properties;
  if (properties) {
    const { nodeId: _nodeId, ...others } = properties;
    const state = { ...rest.$, properties: others } as Record<string, unknown>;
    if (Object.keys(others).length === 0) delete state.properties;
    if (Object.keys(state).length === 0) delete rest.$;
    else rest.$ = state as Json['$'];
  }
  return children ? { ...rest, children: children.map(contentOf) } : rest;
}

// A node's serialized form without durable ids, so blocks compare by what they hold.
function contentKey(json: Json): string {
  let key = contentKeys.get(json);
  if (key === undefined) {
    key = stable(contentOf(json));
    contentKeys.set(json, key);
  }
  return key;
}

// A target without an id (Markdown, an agent's LiteXML) edits the block it pairs with;
// dropping the id would have the node-id transform mint a new one on every peer.
function keepNodeId(current: Json, target: Json): Json {
  const nodeId = nodeIdOf(current);
  if (nodeId === undefined || nodeIdOf(target) !== undefined) return target;
  return { ...target, $: { ...target.$, properties: { ...target.$?.properties, nodeId } } };
}

/** lobe-editor keeps a block's durable id in NodeState at `$.properties.nodeId`. */
export function nodeIdOf(json: Json): string | undefined {
  const nodeId = json.$?.properties?.nodeId;
  return typeof nodeId === 'string' && nodeId.length > 0 ? nodeId : undefined;
}

export function pairable(current: Json, target: Json): boolean {
  if (current.type !== target.type) return false;
  const a = nodeIdOf(current);
  const b = nodeIdOf(target);
  return a === undefined || b === undefined || a === b;
}

function $reconcileChildren(
  parent: ElementNode,
  targets: Json[],
  precomputed?: {
    current: LexicalNode[];
    currentJson: Json[];
    currentStable: string[];
    targetStable: string[];
  },
): void {
  const current = precomputed?.current ?? parent.getChildren();
  const currentJson = precomputed?.currentJson ?? current.map($serialize);
  const currentStable = precomputed?.currentStable ?? currentJson.map(stable);
  const targetStable = precomputed?.targetStable ?? targets.map(stable);
  const pairs = lcs(currentStable, targetStable);
  const result: LexicalNode[] = [];
  let ci = 0;
  let tj = 0;
  for (const [i, j] of [...pairs, [current.length, targets.length] as [number, number]]) {
    const pending = Array.from({ length: i - ci }, (_, k) => ci + k);
    for (let t = tj; t < j; t++) {
      const target = targets[t];
      const blockId = nodeIdOf(target);
      let slot =
        blockId === undefined
          ? -1
          : pending.findIndex(
              (c) => nodeIdOf(currentJson[c]) === blockId && pairable(currentJson[c], target),
            );
      // An id-less target (Markdown) pairs by content first, and never takes a block whose
      // content a later target in this run still matches.
      if (slot === -1) {
        const key = contentKey(target);
        slot = pending.findIndex(
          (c) => contentKey(currentJson[c]) === key && pairable(currentJson[c], target),
        );
      }
      if (slot === -1) {
        const claimed = new Set(targets.slice(t + 1, j).map(contentKey));
        slot = pending.findIndex(
          (c) => pairable(currentJson[c], target) && !claimed.has(contentKey(currentJson[c])),
        );
      }
      if (slot === -1) {
        result.push($build(target));
      } else {
        const [c] = pending.splice(slot, 1);
        result.push($update(current[c], currentJson[c], keepNodeId(currentJson[c], target)));
      }
    }
    if (i < current.length) result.push(current[i]);
    ci = i + 1;
    tj = j + 1;
  }
  const kept = new Set(result.map((node) => node.getKey()));
  for (const node of parent.getChildren()) {
    if (!kept.has(node.getKey())) node.remove(true);
  }
  let prevNode: LexicalNode | null = null;
  let cursor: LexicalNode | null = parent.getFirstChild();
  for (const node of result) {
    if (cursor && cursor.is(node)) {
      prevNode = node;
      cursor = node.getNextSibling();
      continue;
    }
    if (prevNode) {
      prevNode.insertAfter(node);
    } else {
      const first = parent.getFirstChild();
      if (first) first.insertBefore(node);
      else parent.append(node);
    }
    prevNode = node;
    cursor = node.getNextSibling();
  }
}

// A new node holds exactly the target's children. Parsing the whole subtree would apply import
// normalisations once more (an inline code's importJSON adds a cursor each time), so a
// document that already went through them would grow on every reconcile.
function $build(target: Json): LexicalNode {
  if (!target.children) return $parse(target);
  const node = $parse({ ...target, children: [] } as Json);
  if ($isElementNode(node)) $reconcileChildren(node, target.children);
  return node;
}

/**
 * `$parseSerializedNode` that keeps the durable id: a node class whose importJSON does not
 * apply NodeState (the file node) drops it, and the node-id transform that would mint a
 * new one does not run on a stored load.
 */
export function $parse(json: Json): LexicalNode {
  const node = $parseSerializedNode(json);
  const nodeId = nodeIdOf(json);
  if (isValidContentNodeId(nodeId) && $getNodeId(node) !== nodeId) $setNodeId(node, nodeId);
  return node;
}

export interface ReconcileOptions {
  /**
   * The target is the export of a parsed editor state (a loaded document), so its import
   * normalisations already ran: it is written as it is instead of being parsed again.
   */
  parsed?: boolean;
}

export function $reconcileRoot(
  target: SerializedEditorState['root'],
  options: ReconcileOptions = {},
): void {
  const root = $getRoot();
  const targetJson = structuredClone(target) as unknown as Json;
  // Unchanged blocks of an id-less target keep their ids, so re-applying a document is a no-op.
  inheritMissingSerializedNodeIds($serialize(root), targetJson);
  if (shallow(root.getLatest().exportJSON() as Json) !== shallow(targetJson)) {
    root.updateFromJSON(target);
  }
  const current = root.getChildren();
  const currentJson = current.map($serialize);
  const currentStable = currentJson.map(stable);
  const currentStableSet = new Set(currentStable);
  const rawTargets = targetJson.children ?? [];
  const normalized: Json[] = [];
  const targetStable: string[] = [];
  for (const child of rawTargets) {
    const rawKey = stable(child);
    if (options.parsed || currentStableSet.has(rawKey)) {
      normalized.push(child);
      targetStable.push(rawKey);
    } else {
      const norm = $serialize($parseSerializedNode(child));
      normalized.push(norm);
      targetStable.push(stable(norm));
    }
  }
  $reconcileChildren(root, normalized, {
    current,
    currentJson,
    currentStable,
    targetStable,
  });
}
