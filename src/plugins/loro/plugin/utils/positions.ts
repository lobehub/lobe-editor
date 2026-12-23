import type { NodeKey } from 'lexical';
import { Cursor, LoroText, type TreeID } from 'loro-crdt';

import type { LoroBinding } from '../../binding';
import { TEXT_KEY, TREE_NAME } from '../../binding/state';

/**
 * A selection point that survives concurrent edits: a Loro cursor inside a text node's
 * LoroText, or a child index inside an element's tree node.
 */
export type LoroPosition =
  { cursor: Uint8Array; type: 'text' } | { id: TreeID; offset: number; type: 'element' };

export interface LexicalPoint {
  key: NodeKey;
  offset: number;
  type: 'element' | 'text';
}

export function encodePosition(binding: LoroBinding, point: LexicalPoint): LoroPosition | null {
  const id = binding.idOf(point.key);
  if (id === undefined) return null;
  if (point.type === 'element') return { id, offset: point.offset, type: 'element' };
  const tree = binding.doc.getTree(TREE_NAME);
  const text = tree.has(id) ? tree.getNodeByID(id)?.data.get(TEXT_KEY) : undefined;
  if (!(text instanceof LoroText)) return null;
  const cursor = text.getCursor(Math.min(point.offset, text.length));
  if (!cursor) return null;
  const bytes = cursor.encode();
  cursor.free();
  return { cursor: bytes, type: 'text' };
}

export function decodePosition(binding: LoroBinding, position: unknown): LexicalPoint | null {
  if (!position || typeof position !== 'object') return null;
  const value = position as Partial<{
    cursor: Uint8Array;
    id: TreeID;
    offset: number;
    type: string;
  }>;
  if (value.type === 'element' && typeof value.id === 'string') {
    const key = binding.keyOf(value.id);
    return key === undefined ? null : { key, offset: value.offset ?? 0, type: 'element' };
  }
  if (value.type !== 'text' || !(value.cursor instanceof Uint8Array)) return null;
  let cursor: Cursor;
  try {
    cursor = Cursor.decode(value.cursor);
  } catch {
    return null;
  }
  try {
    const at = binding.doc.getCursorPos(cursor);
    const path = binding.doc.getPathToContainer(cursor.containerId());
    const id = path?.[1];
    if (!at || typeof id !== 'string') return null;
    const key = binding.keyOf(id as TreeID);
    return key === undefined ? null : { key, offset: at.offset, type: 'text' };
  } catch {
    return null;
  } finally {
    cursor.free();
  }
}
