/**
 * A long document shaped like the stored-document corpus (real page shapes with text scrambled):
 * code blocks, tables, charts, lists, quotes, callouts, math and images, repeated to `count`
 * top-level blocks with unique node ids. Used to time first content on decorator-heavy pages.
 */
type Json = Record<string, any>;

const fixtures = (
  import.meta as ImportMeta & {
    glob: (pattern: string, options: { eager: true; import: 'default' }) => Record<string, Json>;
  }
).glob('../../../__tests__/stored-document-corpus/fixtures/*.json', {
  eager: true,
  import: 'default',
});

/** Node types the demo's plugins register (diff and mention nodes need other plugins). */
const RENDERED = new Set(
  'root text linebreak tab paragraph list listitem horizontalrule table tablerow tablecell code codeInline chart math mathBlock image block-image video file link autolink link-card link-block-card link-iframe schema-link alert collapsible footnote footnote-section footnote-definition heading quote cursor'.split(
    ' ',
  ),
);
const renderable = (node: Json): boolean =>
  RENDERED.has(node.type) && ((node.children as Json[] | undefined) ?? []).every(renderable);

/** Top-level blocks of the corpus fixtures the page editor (codemirror profile) stores. */
export function corpusBlocks(): Json[] {
  return Object.keys(fixtures)
    .sort()
    .flatMap((name) => {
      const fixture = fixtures[name];
      if (!fixture?.profiles?.includes('codemirror')) return [];
      return ((fixture.input?.root?.children ?? []) as Json[]).filter(renderable);
    });
}

function withIds(node: Json, suffix: string): Json {
  const copy: Json = { ...node };
  const id = copy.$?.properties?.nodeId ?? copy.id;
  if (id !== undefined) {
    copy.$ = { ...copy.$, properties: { ...copy.$?.properties, nodeId: `${id}-${suffix}` } };
    delete copy.id;
  }
  if (Array.isArray(copy.children))
    copy.children = copy.children.map((child: Json) => withIds(child, suffix));
  return copy;
}

export function buildHeavyDocument(count: number) {
  const source = corpusBlocks();
  const children: Json[] = [];
  for (let i = 0; i < count; i++) children.push(withIds(source[i % source.length], String(i)));
  return { root: { children, direction: null, format: '', indent: 0, type: 'root', version: 1 } };
}

/** Counts of the block types in a document, for the demo legend. */
export function blockTypes(document: { root: { children: Json[] } }) {
  const counts = new Map<string, number>();
  const visit = (node: Json) => {
    counts.set(node.type, (counts.get(node.type) ?? 0) + 1);
    (node.children as Json[] | undefined)?.forEach(visit);
  };
  document.root.children.forEach(visit);
  return counts;
}
