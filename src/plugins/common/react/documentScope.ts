/**
 * Set on every editor and renderer root: `document` for the article / panel
 * layouts, `chat` for the compact chat layout.
 */
export const EDITOR_VARIANT_ATTRIBUTE = 'data-lobe-editor-variant';

export type EditorVariantAttribute = 'document' | 'chat';

export const getEditorVariantAttribute = (variant?: 'default' | 'chat'): EditorVariantAttribute =>
  variant === 'chat' ? 'chat' : 'document';

const DOCUMENT = `[${EDITOR_VARIANT_ATTRIBUTE}='document']`;
const CHAT = `[${EDITOR_VARIANT_ATTRIBUTE}='chat']`;

/**
 * Selector for a plugin style that only applies inside a document layout.
 * Pass it the plugin's own selector (`&` by default). The `:not()` keeps the
 * rule off a chat editor nested inside a document, whose nearest root is chat.
 * The leading `*` keeps stylis from gluing a selector that starts with `:` onto
 * the class. Both scopes sit in `:where()`, so the rule weighs no more than the plugin's
 * own selector: it still overrides the plugin's base rule (it comes later), and
 * the document rules in common/react/style.ts (the block after a heading, nested
 * list resets) still override it.
 */
export const inDocumentLayout = (selector = '&') =>
  `*:where(${DOCUMENT}) ${selector}:not(:where(${CHAT} ${selector}))`;

/**
 * Appended to an element selector in the document root's own rules
 * (`.root h1`, `.root p`, …) so they skip a chat editor nested in the
 * document, while still reaching a document nested one level inside chat.
 * Adds no specificity.
 */
export const OUTSIDE_NESTED_CHAT = `:is(:not(:where(${CHAT} *)), :where(${CHAT} ${DOCUMENT} *))`;

/**
 * Content root of a virtualized island. An island holds one top-level block, so it is always the
 * first and last child there: `:first-child`, `:last-child` and sibling combinators cannot see
 * the document order. The virtualized surface marks blocks instead with `data-document-first`,
 * `data-document-last` and `data-after-heading`.
 */
export const ISLAND_CONTENT_SELECTOR = '[data-virtual-editor-content]';

const islandAware = (
  selector: string,
  pseudo: string,
  attribute: string,
  prefix: string,
  suffix: string,
) =>
  `${prefix}${selector}${pseudo}:not(${ISLAND_CONTENT_SELECTOR} > *)${suffix}, ${prefix}${ISLAND_CONTENT_SELECTOR} > ${selector}[${attribute}]${suffix}`;

/** `selector:first-child` in document order, also inside virtualized islands. */
export const documentFirstChild = (selector: string, prefix = '', suffix = '') =>
  islandAware(selector, ':first-child', 'data-document-first', prefix, suffix);

/** `selector:last-child` in document order, also inside virtualized islands. */
export const documentLastChild = (selector: string, prefix = '', suffix = '') =>
  islandAware(selector, ':last-child', 'data-document-last', prefix, suffix);

const HEADINGS = ':is(h1, h2, h3, h4, h5, h6)';

/**
 * The block right after a heading, and that block's first child (a decorator's inner element, a
 * list's first item), also inside virtualized islands. A heading after a heading is left out: it
 * keeps a gap of its own (`headingAfterHeading`).
 */
export const afterHeading = (prefix = '', suffix = '') =>
  [
    `${prefix}${HEADINGS} + :not(:first-child, h1, h2, h3, h4, h5, h6)${suffix}`,
    `${prefix}${HEADINGS} + * > :first-child${suffix}`,
    `${prefix}${ISLAND_CONTENT_SELECTOR} > [data-after-heading]:not(${HEADINGS})${suffix}`,
    `${prefix}${ISLAND_CONTENT_SELECTOR} > [data-after-heading] > :first-child${suffix}`,
  ].join(', ');

/** A heading right after another heading, also inside virtualized islands. */
export const headingAfterHeading = (prefix = '', suffix = '') =>
  [
    `${prefix}${HEADINGS} + ${HEADINGS}${suffix}`,
    `${prefix}${ISLAND_CONTENT_SELECTOR} > ${HEADINGS}[data-after-heading]${suffix}`,
  ].join(', ');
