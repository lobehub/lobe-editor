import {
  $getSelection,
  $getSlotNames,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  $parseSerializedNode,
  type ElementNode,
  type LexicalNode,
  type TextNode,
} from 'lexical';

import { $getNodeId } from '@/plugins/common/node/node-id';

import { $serializeBlock, type SerializedBlock } from '../utils/serialize';

/**
 * Brings one node to a serialized target in place. Return the node now standing in its place, or
 * null to let the generic update run.
 */
export type SyncAdapter = (node: LexicalNode, next: SerializedBlock) => LexicalNode | null;

/** Fields a node keeps when it is updated in place: its identity, its tree links and its state. */
const KEPT_FIELDS = new Set([
  '__cachedText',
  '__first',
  '__key',
  '__last',
  '__next',
  '__parent',
  '__prev',
  '__size',
  '__slots',
  '__state',
  '__type',
]);

const adapters = new Map<string, SyncAdapter>();

/**
 * Overrides the in-place update of one node type. The generic update (copy the fields of a node
 * imported from the target, then `updateFromJSON`) covers every lobe-editor node; an adapter is
 * only needed for a node whose fields are not all set by `importJSON`.
 */
export function registerSyncAdapter(type: string, adapter: SyncAdapter): () => void {
  adapters.set(type, adapter);
  return () => {
    if (adapters.get(type) === adapter) adapters.delete(type);
  };
}

const nodeIdOf = (data: SerializedBlock): string | undefined => {
  const id = data.$?.properties?.nodeId;
  return typeof id === 'string' && id ? id : undefined;
};

/** Remote text changed around a caret in this node: keep the caret beside the same characters. */
function $shiftSelection(node: TextNode, before: string, after: string) {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return;
  const key = node.getKey();
  let prefix = 0;
  const shortest = Math.min(before.length, after.length);
  while (prefix < shortest && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < shortest - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  )
    suffix++;
  const oldEnd = before.length - suffix;
  const newEnd = after.length - suffix;
  for (const point of [selection.anchor, selection.focus]) {
    if (point.key !== key || point.type !== 'text' || point.offset <= prefix) continue;
    point.set(key, point.offset >= oldEnd ? point.offset + newEnd - oldEnd : newEnd, 'text');
  }
}

function $replace(node: LexicalNode, next: SerializedBlock): LexicalNode {
  const replacement = $parseSerializedNode(next);
  node.replace(replacement);
  return replacement;
}

/** The node's own fields from a node imported from `next`: what `importJSON` sets, including constructor arguments. */
function $copyImportedFields(node: LexicalNode, next: SerializedBlock): boolean {
  const imported = $parseSerializedNode(
    $isElementNode(node) ? { ...next, children: [] } : next,
  ) as unknown as Record<string, unknown>;
  if (imported.constructor !== node.constructor) return false;
  const writable = node.getWritable() as unknown as Record<string, unknown>;
  for (const field of Object.keys(imported))
    if (field.startsWith('__') && !KEPT_FIELDS.has(field)) writable[field] = imported[field];
  // Base fields and NodeState (`$`, node ids included) come from the JSON itself.
  (writable as unknown as LexicalNode).updateFromJSON(next as never);
  return true;
}

const sameJSON = (node: LexicalNode, next: SerializedBlock) =>
  JSON.stringify($serializeBlock(node)) === JSON.stringify(next);

/**
 * Brings `node` to `next` in place when the types match, keeping its key and the keys of the
 * descendants that match (by node id, else by position); a type change replaces it. Keys are what
 * a collaboration binding tracks nodes by and what React keys decorators by, so an in-place update
 * keeps a CodeMirror caret, a chart's state and a peer's concurrent edit. Returns the node now
 * standing in its place.
 */
export function $syncNode(node: LexicalNode, next: SerializedBlock): LexicalNode {
  if (node.getType() !== next.type || next.$slots || $getSlotNames(node).length > 0)
    return $replace(node, next);
  if (sameJSON(node, next)) return node;
  const adapted = adapters.get(next.type)?.(node, next);
  if (adapted) return adapted;
  const before = $isTextNode(node) ? node.getTextContent() : '';
  if (!$copyImportedFields(node, next)) return $replace(node, next);
  if ($isTextNode(node) && before !== next.text) $shiftSelection(node, before, next.text);
  if ($isElementNode(node)) $syncChildren(node.getLatest(), next.children ?? []);
  return node.getLatest();
}

/**
 * Brings the children of `parent` to `data`: children are matched by node id, an id-less target
 * takes the unmatched child of the same type at its position, the rest are created; unmatched
 * children are removed after the new ones are in place, so a parent that cannot be empty survives.
 */
export function $syncChildren(parent: ElementNode, data: SerializedBlock[]): LexicalNode[] {
  const previous = parent.getChildren();
  const byId = new Map<string, LexicalNode>();
  for (const child of previous) {
    const id = $getNodeId(child);
    if (id && !byId.has(id)) byId.set(id, child);
  }
  const claimed = new Set(data.map(nodeIdOf).filter((id): id is string => !!id));
  const used = new Set<LexicalNode>();
  const result = data.map((next, index) => {
    const id = nodeIdOf(next);
    let match = id ? byId.get(id) : undefined;
    if (match && (used.has(match) || match.getType() !== next.type)) match = undefined;
    if (!match) {
      const candidate = previous[index];
      const candidateId = candidate && $getNodeId(candidate);
      if (
        candidate &&
        !used.has(candidate) &&
        candidate.getType() === next.type &&
        !(candidateId && claimed.has(candidateId))
      )
        match = candidate;
    }
    if (!match) return $parseSerializedNode(next);
    used.add(match);
    return $syncNode(match, next);
  });
  let tail: LexicalNode | null = null;
  for (const node of result) {
    if (tail === null) {
      const first = parent.getFirstChild();
      if (!first) parent.append(node);
      else if (!first.is(node)) first.insertBefore(node);
    } else if (!tail.getNextSibling()?.is(node)) tail.insertAfter(node);
    tail = node;
  }
  for (const child of previous)
    if (!used.has(child) && child.isAttached() && !result.some((node) => node.is(child)))
      child.remove(true);
  return result.map((node) => node.getLatest());
}
