import type { LexicalEditor, SerializedEditorState } from 'lexical';
import { LoroDoc } from 'loro-crdt';

import { createHeadlessEditor, type HeadlessEditor } from '@/headless';

import { createLoroBinding, type LoroBinding } from '../binding';

export interface Peer {
  binding: LoroBinding;
  doc: LoroDoc;
  editor: LexicalEditor;
  headless: HeadlessEditor;
}

const headlessByEditor = new WeakMap<LexicalEditor, HeadlessEditor>();

/** A lobe-editor headless editor: every default node, plus the node-id transforms. */
export function createEditor(): LexicalEditor {
  const headless = createHeadlessEditor();
  const editor = headless.kernel.getLexicalEditor()!;
  headlessByEditor.set(editor, headless);
  return editor;
}

export function headlessOf(editor: LexicalEditor): HeadlessEditor {
  return headlessByEditor.get(editor)!;
}

export function createPeer(peerId: number, from?: Peer): Peer {
  const doc = new LoroDoc();
  doc.setPeerId(peerId);
  if (from) doc.import(from.doc.export({ mode: 'snapshot' }));
  const editor = createEditor();
  const binding = createLoroBinding(editor, doc);
  return { binding, doc, editor, headless: headlessOf(editor) };
}

export function sync(a: Peer, b: Peer): void {
  const toB = a.doc.export({ from: b.doc.oplogVersion(), mode: 'update' });
  const toA = b.doc.export({ from: a.doc.oplogVersion(), mode: 'update' });
  b.binding.import(toB);
  a.binding.import(toA);
}

export function rootJSON(peer: Peer): unknown {
  return peer.editor.getEditorState().toJSON().root;
}

/**
 * Parse Markdown with lobe-editor's own reader. `ids` stamps durable node ids
 * (`$.properties.nodeId`) onto the top-level blocks, in order.
 */
export function parseMarkdown(markdown: string, ids: Array<string | undefined> = []) {
  const headless = createHeadlessEditor();
  headless.hydrateMarkdown(markdown);
  const state = headless.kernel.getDocument('json') as unknown as SerializedEditorState;
  headless.destroy();
  const children = state.root.children as Array<Record<string, any>>;
  stripNodeIds(state.root);
  ids.forEach((id, index) => {
    const child = children[index];
    if (!child || id === undefined) return;
    child.$ = { ...child.$, properties: { ...child.$?.properties, nodeId: id } };
  });
  return state;
}

/** Drops every durable node id, for comparing states whose ids were minted independently. */
export function withoutNodeIds<T>(value: T): T {
  const copy = structuredClone(value);
  stripNodeIds(copy);
  return copy;
}

function stripNodeIds(node: any): void {
  if (!node || typeof node !== 'object') return;
  delete node.id;
  if (node.$?.properties) {
    delete node.$.properties.nodeId;
    if (Object.keys(node.$.properties).length === 0) delete node.$.properties;
    if (Object.keys(node.$).length === 0) delete node.$;
  }
  (node.children as unknown[] | undefined)?.forEach(stripNodeIds);
}
