import { $getNodeByKey } from 'lexical';
import { useEffect } from 'react';

import { $blockIdOf } from '@/plugins/virtualization/core/document';
import { getBlockLocator, watchBlockLocator } from '@/plugins/virtualization/locator/registry';
import type { IEditor } from '@/types';

import type { ITocService } from '../../service';
import {
  type GetTocScrollContainer,
  resolveTocScrollContainer,
} from '../getNearestScrollContainer';

interface UseActiveHeadingOptions {
  editor: IEditor;
  getScrollContainer?: GetTocScrollContainer;
  offsetTop: number;
  service: ITocService | null;
}

export function useActiveHeading({
  editor,
  getScrollContainer,
  offsetTop,
  service,
}: UseActiveHeadingOptions) {
  useEffect(() => {
    const lexicalEditor = editor.getLexicalEditor();
    if (!lexicalEditor || !service) {
      service?.setActiveKey(null);
      return;
    }

    const scrollContainer = resolveTocScrollContainer(editor, getScrollContainer);
    let frameId: null | number = null;

    const measure = () => {
      const flatItems = service.getFlatItems();
      if (flatItems.length === 0) {
        service.setActiveKey(null);
        return;
      }

      let nextActiveKey = flatItems[0]?.key ?? null;
      const containerTop =
        scrollContainer instanceof Window ? 0 : scrollContainer.getBoundingClientRect().top;
      // A virtualized surface mounts only the blocks near the viewport: place the others by the
      // block locator (estimated until measured), through the top-level block holding the heading.
      const locator = getBlockLocator(lexicalEditor);
      const blockIds = locator
        ? lexicalEditor.getEditorState().read(
            () =>
              new Map(
                flatItems.map((item) => {
                  const node = $getNodeByKey(item.key);
                  const block = node?.getTopLevelElement() ?? node;
                  return [item.key, block ? $blockIdOf(block) : null] as const;
                }),
              ),
          )
        : null;

      for (const item of flatItems) {
        const element = lexicalEditor.getElementByKey(item.key);
        const blockId = blockIds?.get(item.key);
        const clientTop = element
          ? element.getBoundingClientRect().top
          : blockId && locator
            ? locator.clientTop(blockId)
            : null;
        if (clientTop === null) continue;

        const top = clientTop - containerTop;
        if (top <= offsetTop + 1) {
          nextActiveKey = item.key;
        } else {
          break;
        }
      }

      service.setActiveKey(nextActiveKey);
    };

    const scheduleMeasure = () => {
      if (frameId !== null) return;

      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        measure();
      });
    };

    measure();
    // Re-measure when the surface's locator changes (installed, mounted set, heights).
    let stopLocator = getBlockLocator(lexicalEditor)?.subscribe(scheduleMeasure);
    const stopWatching = watchBlockLocator(lexicalEditor, () => {
      stopLocator?.();
      stopLocator = getBlockLocator(lexicalEditor)?.subscribe(scheduleMeasure);
      scheduleMeasure();
    });
    const scrollOptions = { passive: true } as const;
    const documentScrollOptions = { capture: true, passive: true } as const;
    scrollContainer.addEventListener('scroll', scheduleMeasure, scrollOptions);
    document.addEventListener('scroll', scheduleMeasure, documentScrollOptions);
    window.addEventListener('resize', scheduleMeasure);

    return () => {
      stopWatching();
      stopLocator?.();
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }

      scrollContainer.removeEventListener('scroll', scheduleMeasure, false);
      document.removeEventListener('scroll', scheduleMeasure, true);
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [editor, getScrollContainer, offsetTop, service]);
}
