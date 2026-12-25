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
