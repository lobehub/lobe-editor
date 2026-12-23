import type { SerializedBlock } from '../utils/serialize';

type Json = Record<string, unknown>;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The one splice taking `before` to `after`: [start, end) of `before` replaced by `text`. */
function spliceOf(before: string, after: string) {
  let start = 0;
  const shortest = Math.min(before.length, after.length);
  while (start < shortest && before[start] === after[start]) start++;
  let suffix = 0;
  while (
    suffix < shortest - start &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  )
    suffix++;
  return { end: before.length - suffix, start, text: after.slice(start, after.length - suffix) };
}

/**
 * Three-way merge of one string: both sides' edits when they touch different characters; where
 * they overlap, this side's (`local`) characters win over that stretch.
 */
export function mergeText(base: string, local: string, theirs: string): string {
  if (local === base || local === theirs) return theirs;
  if (theirs === base) return local;
  const mine = spliceOf(base, local);
  const other = spliceOf(base, theirs);
  const shift = other.text.length - (other.end - other.start);
  if (mine.end <= other.start)
    return theirs.slice(0, mine.start) + mine.text + theirs.slice(mine.end);
  if (other.end <= mine.start)
    return theirs.slice(0, mine.start + shift) + mine.text + theirs.slice(mine.end + shift);
  const start = Math.min(mine.start, other.start);
  const end = Math.max(mine.end, other.end);
  const grow = mine.text.length - (mine.end - mine.start);
  return theirs.slice(0, start) + local.slice(start, end + grow) + theirs.slice(end + shift);
}

function mergeChildren(base: Json[], local: Json[], theirs: Json[]): Json[] {
  if (same(local, base)) return theirs;
  if (same(theirs, base) || same(local, theirs)) return local;
  const aligned =
    base.length === local.length &&
    base.length === theirs.length &&
    base.every((node, i) => node.type === local[i].type && node.type === theirs[i].type);
  // A structural change on both sides (a node split or added in the same block): this side wins.
  if (!aligned) return local;
  return base.map((node, i) => mergeNode(node, local[i], theirs[i]));
}

function mergeNode(base: Json, local: Json, theirs: Json): Json {
  if (same(local, base)) return theirs;
  if (same(theirs, base) || same(local, theirs)) return local;
  if (local.type !== base.type || theirs.type !== base.type) return local;
  const out: Json = { ...theirs };
  for (const key of new Set([...Object.keys(base), ...Object.keys(local)])) {
    if (key === 'children' || key === 'text' || same(local[key], base[key])) continue;
    if (key in local) out[key] = local[key];
    else delete out[key];
  }
  if (typeof local.text === 'string')
    out.text = mergeText(String(base.text ?? ''), local.text, String(theirs.text ?? ''));
  if (Array.isArray(local.children))
    out.children = mergeChildren(
      (base.children as Json[]) ?? [],
      local.children as Json[],
      (theirs.children as Json[]) ?? [],
    );
  return out;
}

/**
 * The island's edit applied to the document's current rows: `base` is what the island was bound
 * from, `local` what it holds now, `theirs` what the document holds now (a change that arrived
 * while the island could not rebind, during an IME composition). Edits on both sides are kept;
 * where both changed the same stretch of text or the same block structure, the island's wins.
 */
export function mergeBlocks(
  base: SerializedBlock[],
  local: SerializedBlock[],
  theirs: SerializedBlock[],
): SerializedBlock[] {
  return mergeChildren(
    base as unknown as Json[],
    local as unknown as Json[],
    theirs as unknown as Json[],
  ) as unknown as SerializedBlock[];
}
