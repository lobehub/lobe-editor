import type { SerializedEditorState } from 'lexical';

import Editor, { moment } from '@/editor-kernel';
import { DEFAULT_HEADLESS_EDITOR_PLUGINS } from '@/headless';
import { CodeblockPlugin } from '@/plugins/codeblock/plugin';
import { CodemirrorPlugin } from '@/plugins/codemirror-block/plugin';
import { LinkHighlightPlugin } from '@/plugins/link-highlight/plugin';
import type { IPlugin } from '@/types';

/**
 * Which code block implementation the document was written with. Both register the `code`
 * node type, so a document is loaded with one or the other: `codemirror` (the page editor and
 * the headless editor) stores `code` as a string, `codeblock` (chat input) stores
 * `code-highlight` children.
 */
export type CorpusProfile = 'codeblock' | 'codemirror';

/** `dom`: a Kernel attached to a root element (reconciliation runs). `headless`: no DOM. */
export type CorpusMode = 'dom' | 'headless';

export interface CorpusLoadResult {
  errors: string[];
  output: SerializedEditorState;
}

export const pluginsForProfile = (profile: CorpusProfile): IPlugin[] => [
  ...(profile === 'codemirror'
    ? DEFAULT_HEADLESS_EDITOR_PLUGINS
    : DEFAULT_HEADLESS_EDITOR_PLUGINS.map((plugin) =>
        plugin === CodemirrorPlugin ? CodeblockPlugin : plugin,
      )),
  LinkHighlightPlugin,
];

// jsdom has no ResizeObserver; the table plugin observes its scroll container.
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    disconnect() {}
    observe() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver;
}

/**
 * Loads a stored document the way the page editor does (`setDocument('json', data, { keepId:
 * true })`), lets pending updates and transforms settle, and exports it again.
 */
export async function loadStoredDocument(
  data: unknown,
  profile: CorpusProfile,
  mode: CorpusMode,
): Promise<CorpusLoadResult> {
  const errors: string[] = [];
  const kernel = Editor.createEditor();
  kernel.registerPlugins(pluginsForProfile(profile));
  let root: HTMLElement | undefined;
  if (mode === 'dom') {
    root = document.createElement('div');
    document.body.append(root);
    kernel.setRootElement(root);
  } else {
    kernel.initHeadlessEditor();
  }
  const lexical = kernel.getLexicalEditor()!;
  const originalOnError = lexical._onError;
  lexical._onError = (error: Error) => {
    errors.push(error.message);
  };
  try {
    kernel.setDocument('json', structuredClone(data), { keepId: true });
    await moment();
    await moment();
    const output = kernel.getDocument('json') as unknown as SerializedEditorState;
    return { errors, output: JSON.parse(JSON.stringify(output)) };
  } catch (error) {
    errors.push((error as Error).message);
    return { errors, output: { root: null } as unknown as SerializedEditorState };
  } finally {
    lexical._onError = originalOnError;
    kernel.destroy();
    root?.remove();
  }
}

type JSONRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JSONRecord =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const collectNodeIds = (node: unknown, ids: Set<string>) => {
  if (!isRecord(node)) return;
  if (typeof node.id === 'string') ids.add(node.id);
  const nodeId = (node.$ as { properties?: { nodeId?: unknown } } | undefined)?.properties?.nodeId;
  if (typeof nodeId === 'string') ids.add(nodeId);
  if (Array.isArray(node.children)) node.children.forEach((child) => collectNodeIds(child, ids));
};

const stripMintedIds = (node: unknown, known: Set<string>): unknown => {
  if (Array.isArray(node)) return node.map((child) => stripMintedIds(child, known));
  if (!isRecord(node)) return node;
  const next: JSONRecord = {};
  for (const [key, value] of Object.entries(node)) next[key] = stripMintedIds(value, known);
  if (typeof next.id === 'string' && !known.has(next.id)) delete next.id;
  const state = next.$ as JSONRecord | undefined;
  const properties = state?.properties as JSONRecord | undefined;
  if (
    state &&
    properties &&
    typeof properties.nodeId === 'string' &&
    !known.has(properties.nodeId)
  ) {
    const { nodeId: _minted, ...rest } = properties;
    const nextState: JSONRecord = { ...state };
    if (Object.keys(rest).length > 0) nextState.properties = rest;
    else delete nextState.properties;
    if (Object.keys(nextState).length > 0) next.$ = nextState;
    else delete next.$;
  }
  return next;
};

/**
 * Removes node ids the load minted for nodes that were stored without one. Ids that were
 * stored are kept, so a changed or dropped stored id still shows up as a difference.
 */
export function withoutMintedIds<T>(output: T, input: unknown): T {
  const known = new Set<string>();
  collectNodeIds((input as { root?: unknown })?.root, known);
  return stripMintedIds(output, known) as T;
}

/**
 * Masks values that depend on timing or on how many nodes were created before the load: the
 * change id a migrated legacy table-cell diff gets from a node key, and code-highlight tokens.
 */
export function withoutVolatileValues<T>(value: T): T {
  if (Array.isArray(value)) return value.map((child) => withoutVolatileValues(child)) as T;
  if (!isRecord(value)) return value;
  if (value.type === 'code' && Array.isArray(value.children)) {
    // Highlighting runs asynchronously and re-tokenises with the current theme; compare the
    // code text, not its tokens.
    const text = (value.children as JSONRecord[])
      .map((child) =>
        child.type === 'linebreak' ? '\n' : child.type === 'tab' ? '\t' : String(child.text ?? ''),
      )
      .join('');
    const { children: _tokens, ...rest } = value;
    return { ...withoutVolatileValues(rest), codeText: text } as T;
  }
  const next: JSONRecord = {};
  for (const [key, child] of Object.entries(value)) {
    next[key] =
      key === 'changeId' && typeof child === 'string' && /^legacy-table-cell-\d+$/.test(child)
        ? 'legacy-table-cell-<key>'
        : withoutVolatileValues(child);
  }
  return next as T;
}

const EXPORT_DEFAULTS: Record<string, unknown> = { direction: null, indent: 0, value: 1 };

/**
 * Drops fields Lexical 0.54 exports with their default value where the stored node omitted
 * them (`indent: 0`, `direction: null` on elements, `value: 1` on list items). Import reads a
 * missing field as that default, so both describe the same document.
 */
export function withoutAddedDefaults<T>(output: T, reference: unknown): T {
  if (Array.isArray(output)) {
    const ref = Array.isArray(reference) ? reference : [];
    return output.map((child, index) => withoutAddedDefaults(child, ref[index])) as T;
  }
  if (!isRecord(output)) return output;
  const ref = isRecord(reference) ? reference : {};
  const next: JSONRecord = {};
  for (const [key, value] of Object.entries(output)) {
    if (!(key in ref) && key in EXPORT_DEFAULTS && Object.is(EXPORT_DEFAULTS[key], value)) continue;
    next[key] = withoutAddedDefaults(value, ref[key]);
  }
  return next as T;
}

/** The comparable form of a loaded document: minted ids removed, key-derived values masked. */
export function comparableOutput<T>(output: T, input: unknown): T {
  return withoutVolatileValues(withoutMintedIds(output, input));
}

export type PatchPath = Array<number | string>;
export type PatchOp = { del: PatchPath } | { path: PatchPath; set: unknown };

/** The operations that turn `from` into `to`; an array whose length changed is replaced whole. */
export function makePatch(from: unknown, to: unknown, path: PatchPath = [], ops: PatchOp[] = []) {
  if (Object.is(from, to)) return ops;
  if (Array.isArray(from) && Array.isArray(to) && from.length === to.length) {
    for (let i = 0; i < to.length; i++) makePatch(from[i], to[i], [...path, i], ops);
    return ops;
  }
  if (isRecord(from) && isRecord(to)) {
    for (const key of Object.keys(from)) if (!(key in to)) ops.push({ del: [...path, key] });
    for (const key of Object.keys(to)) makePatch(from[key], to[key], [...path, key], ops);
    return ops;
  }
  if (JSON.stringify(from) !== JSON.stringify(to)) ops.push({ path, set: to });
  return ops;
}

/** Applies {@link makePatch} operations to a copy of `value`. */
export function applyPatch<T>(value: T, ops: PatchOp[]): T {
  const root = { value: structuredClone(value) } as JSONRecord;
  for (const op of ops) {
    const path = ['value', ...('del' in op ? op.del : op.path)];
    let parent = root as any;
    for (const key of path.slice(0, -1)) parent = parent[key];
    const last = path.at(-1)!;
    if ('del' in op) delete parent[last];
    else parent[last] = structuredClone(op.set);
  }
  return root.value as T;
}

/** Paths at which two JSON values differ, for readable failures. */
export function diffPaths(a: unknown, b: unknown, path = '$', out: string[] = [], limit = 12) {
  if (out.length >= limit) return out;
  if (Object.is(a, b)) return out;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) out.push(`${path}.length: ${a.length} → ${b.length}`);
    for (let i = 0; i < Math.min(a.length, b.length); i++)
      diffPaths(a[i], b[i], `${path}[${i}]`, out, limit);
    return out;
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of [...keys].sort()) {
      if (!(key in a)) out.push(`${path}.${key}: added ${JSON.stringify(b[key])?.slice(0, 80)}`);
      else if (!(key in b)) out.push(`${path}.${key}: removed`);
      else diffPaths(a[key], b[key], `${path}.${key}`, out, limit);
      if (out.length >= limit) break;
    }
    return out;
  }
  out.push(`${path}: ${JSON.stringify(a)?.slice(0, 80)} → ${JSON.stringify(b)?.slice(0, 80)}`);
  return out;
}
