/**
 * Set on every editor and renderer root: `document` for the article / panel
 * layouts, `chat` for the compact chat layout.
 */
export const EDITOR_VARIANT_ATTRIBUTE = 'data-lobe-editor-variant';

export type EditorVariantAttribute = 'document' | 'chat';

export const getEditorVariantAttribute = (variant?: 'default' | 'chat'): EditorVariantAttribute =>
  variant === 'chat' ? 'chat' : 'document';

/**
 * Selector for a plugin style that only applies inside a document layout.
 * Pass it the plugin's own selector (`&` by default). The `:not()` keeps the
 * rule off a chat editor nested inside a document, whose nearest root is chat.
 */
export const inDocumentLayout = (selector = '&') =>
  `[${EDITOR_VARIANT_ATTRIBUTE}='document'] ${selector}:not([${EDITOR_VARIANT_ATTRIBUTE}='chat'] ${selector})`;
