/**
 * A Mermaid block opens on its diagram; an empty one opens on the code, since there is nothing to
 * draw yet and the editor would be hidden behind an empty preview.
 */
export const opensOnPreview = (lang: string | undefined, code: string) =>
  lang === 'mermaid' && code.trim() !== '';

/**
 * Whether the block shows its diagram instead of its code. Never with no code to draw: the
 * preview would be empty and hide the editor, leaving nothing to type into.
 */
export const showsPreview = (preview: boolean, lang: string, code: string) =>
  preview && lang === 'mermaid' && code.trim() !== '';
