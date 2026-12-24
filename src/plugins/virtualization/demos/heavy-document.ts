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

const paragraph = (text: string): Json => ({
  children: [{ detail: 0, format: 0, mode: 'normal', style: '', text, type: 'text', version: 1 }],
  direction: null,
  format: '',
  indent: 0,
  textFormat: 0,
  textStyle: '',
  type: 'paragraph',
  version: 1,
});

/**
 * Footnote references early, midway and late in the page, and their definitions in a section at
 * the end, out of order: the numbers come from the whole document, not from the mounted blocks.
 */
function addFootnotes(children: Json[]) {
  const cited: string[] = [];
  for (const [identifier, from] of [
    ['early', 0.01],
    ['middle', 0.5],
    ['late', 0.9],
  ] as const) {
    const start = Math.floor(children.length * from);
    const target = children.slice(start).find((node) => node.type === 'paragraph');
    if (!target) continue;
    target.children = [...(target.children ?? []), { identifier, type: 'footnote', version: 1 }];
    cited.push(identifier);
  }
  if (!cited.length) return;
  children.push({
    children: [...cited].reverse().map((identifier) => ({
      children: [paragraph(`The ${identifier} note.`)],
      direction: null,
      format: '',
      identifier,
      indent: 0,
      type: 'footnote-definition',
      version: 1,
    })),
    direction: null,
    format: '',
    indent: 0,
    type: 'footnote-section',
    version: 1,
  });
}

export function buildHeavyDocument(count: number) {
  const source = corpusBlocks();
  const children: Json[] = [];
  for (let i = 0; i < count; i++) children.push(withIds(source[i % source.length], String(i)));
  addFootnotes(children);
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
