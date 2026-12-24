import { $isHeadingNode } from '@lexical/rich-text';
import { $getNodeByKey, type LexicalNode } from 'lexical';

import { $getNodeId } from '@/plugins/common/node/node-id';
import { IHeadingService } from '@/plugins/common/service/i-heading-service';
import type { IEditor } from '@/types';

import { $blockIdOf } from '../core/document';

/**
 * Heading anchors (`#slug`) of the whole document, read from the document editor: its heading
 * service deduplicates slugs over every heading, which one-block islands cannot. The slug of a
 * heading id is cached per slug map (the service makes a new one only when a heading changes),
 * so an edit elsewhere does not walk the document.
 */
export function createHeadingAnchors(kernel: IEditor) {
  let cache: { bySlugOwner: Map<string, string>; slugs: ReadonlyMap<string, string> } | null = null;
  const context = () => {
    const editor = kernel.getLexicalEditor();
    const service = kernel.requireService(IHeadingService);
    return editor && service ? { editor, service } : null;
  };
  /** Heading nodeId → slug. */
  const owners = () => {
    const found = context();
    if (!found) return null;
    const slugs = found.service.getSlugs();
    if (cache?.slugs !== slugs) {
      const bySlugOwner = new Map<string, string>();
      found.editor.getEditorState().read(() => {
        for (const [key, slug] of slugs) {
          const heading = $getNodeByKey(key);
          const id = heading && $getNodeId(heading);
          if (id) bySlugOwner.set(id, slug);
        }
      });
      cache = { bySlugOwner, slugs };
    }
    return cache.bySlugOwner;
  };
  return {
    /** The slug of the heading with this nodeId, or null. */
    anchorOf: (nodeId: string) => owners()?.get(nodeId) ?? null,
    /** The top-level block holding the heading with this slug, or null. */
    blockOfSlug: (slug: string) => {
      const found = context();
      if (!found) return null;
      const key = [...found.service.getSlugs()].find(([, value]) => value === slug)?.[0];
      if (!key) return null;
      return found.editor.getEditorState().read(() => {
        const heading: LexicalNode | null = $getNodeByKey(key);
        if (!$isHeadingNode(heading) || !heading.isAttached()) return null;
        return $blockIdOf(heading.getTopLevelElementOrThrow());
      });
    },
  };
}
