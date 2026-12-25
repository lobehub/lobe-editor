/**
 * A Mermaid block opens on its diagram; an empty one opens on the code, since there is nothing to
 * draw yet and the editor would be hidden behind an empty preview.
 */
export const opensOnPreview = (lang: string | undefined, code: string) =>
  lang === 'mermaid' && code.trim() !== '';
