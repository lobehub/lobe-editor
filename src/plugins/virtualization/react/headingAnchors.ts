import { $isHeadingNode } from '@lexical/rich-text';
import { $getRoot, $isElementNode, type EditorState, type LexicalNode } from 'lexical';

import { $getNodeId } from '@/plugins/common/node/node-id';
import { IHeadingService } from '@/plugins/common/service/i-heading-service';
import type { IEditor } from '@/types';

import { $blockIdOf } from '../core/document';

interface Anchors {
  /** Heading nodeId → slug. */
  bySlugOwner: Map<string, string>;
  /** Slug → id of the top-level block holding the heading. */
  blockOf: Map<string, string>;
}

/**
 * Heading anchors (`#slug`) of the whole document, read from the document editor: its heading
 * service deduplicates slugs over every heading, which one-block islands cannot. Cached per
 * editor state.
 */
export function createHeadingAnchors(kernel: IEditor) {
  const cache = new WeakMap<EditorState, Anchors>();
  const read = (): Anchors | null => {
    const editor = kernel.getLexicalEditor();
    const service = kernel.requireService(IHeadingService);
    if (!editor || !service) return null;
    const state = editor.getEditorState();
    let anchors = cache.get(state);
    if (!anchors) {
      const bySlugOwner = new Map<string, string>();
      const blockOf = new Map<string, string>();
      state.read(() => {
        const visit = (node: LexicalNode, top: LexicalNode) => {
          if ($isHeadingNode(node)) {
            const slug = service.getSlug(node.getKey());
            const id = $getNodeId(node);
            if (slug && id) bySlugOwner.set(id, slug);
            if (slug) blockOf.set(slug, $blockIdOf(top));
            return;
          }
          if ($isElementNode(node)) node.getChildren().forEach((child) => visit(child, top));
        };
        $getRoot()
          .getChildren()
          .forEach((block) => visit(block, block));
      });
      anchors = { blockOf, bySlugOwner };
      cache.set(state, anchors);
    }
    return anchors;
  };
  return {
    /** The slug of the heading with this nodeId, or null. */
    anchorOf: (nodeId: string) => read()?.bySlugOwner.get(nodeId) ?? null,
    /** The top-level block holding the heading with this slug, or null. */
    blockOfSlug: (slug: string) => read()?.blockOf.get(slug) ?? null,
  };
}
