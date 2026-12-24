'use client';

import { cx } from '@lobehub/ui';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';

import Editor, { EDITOR_THEME_KEY } from '@/editor-kernel';
import { useLexicalComposerContext } from '@/editor-kernel/react/react-context';
import { CommonPlugin } from '@/plugins/common/plugin';
import { ReactEditorContent, ReactPlainText } from '@/plugins/common/react';
import { getEditorRootProps } from '@/plugins/common/react/editorRoot';
import { getMarkdownThemeStyles, styles as commonStyles } from '@/plugins/common/react/style';
import { MarkdownPlugin } from '@/plugins/markdown/plugin';
import type { IEditor, IEditorKernel } from '@/types';
import { createDebugLogger } from '@/utils/debug';

import { EditorRecycler } from '../core/recycler';
import { createRecyclerBlockLocator, type RecyclerBlockLocator } from '../locator/recycler-locator';
import { registerBlockLocator } from '../locator/registry';
import type { EditorVirtualizationOptions } from '../types';
import { createHeadingAnchors } from './headingAnchors';
import { islandPlugins, unsupportedPlugins } from './islandPlugins';
import { IslandSlot } from './IslandSlot';
import { ReactBlockLocatorPlugin } from './ReactBlockLocatorPlugin';
import { styles } from './style';
import type { ReactVirtualizedPlainTextProps } from './type';

type RecyclerState =
  { controller: EditorRecycler; locator: RecyclerBlockLocator } | { error: string };

const DEFAULT_DOCUMENT_OPTIONS = { keepId: true };
const logger = createDebugLogger('plugin', 'virtualization');

/**
 * An island kernel with the document editor's plugins and configs. It translates through the
 * document editor, so a locale registered there (before or after the island exists) is the one
 * its decorators show, and it takes over theme classes the document editor set at runtime.
 * React context reaches island decorators on its own: islands render through portals inside this
 * component's tree.
 */
function islandFactory(master: IEditor) {
  return () => {
    const island = Editor.createEditor();
    island.registerPlugins(islandPlugins((master as IEditorKernel).getPlugins()));
    island.t = ((key, params) => master.t(key, params)) as IEditor['t'];
    island.on('initialized', () => {
      const own = island.getTheme() as Record<string, unknown>;
      for (const [key, value] of Object.entries(master.getTheme() as Record<string, unknown>))
        if (key !== EDITOR_THEME_KEY && own[key] !== value)
          island.updateTheme(key, value as string | Record<string, string>);
    });
    return island;
  };
}

function Contents({
  className,
  controller,
  editable,
  locator,
}: {
  className: string;
  controller: EditorRecycler;
  editable: boolean;
  locator: RecyclerBlockLocator;
}) {
  const [, forceUpdate] = useReducer((version: number) => version + 1, 0);
  useLayoutEffect(() => controller.subscribe(forceUpdate), [controller]);
  // Slots bind in their own layout effects, which run first; then measure what they rendered.
  useLayoutEffect(() => {
    controller.commitLayout();
    locator.committed();
  });
  return (
    <>
      {controller.pool.slots.map((slot) => (
        <IslandSlot
          className={className}
          controller={controller}
          editable={editable}
          key={slot.id}
          slot={slot}
        />
      ))}
    </>
  );
}

const VirtualSurface = memo<ReactVirtualizedPlainTextProps & { onFallback: () => void }>(
  ({
    onFallback,
    className,
    content,
    documentOptions = DEFAULT_DOCUMENT_OPTIONS,
    editable = false,
    estimateBlockHeight,
    markdownOption = true,
    overscan,
    preserveCapacity,
    scrollContainer,
    selectionMergeLimit,
    selectionPinLimit,
    style,
    theme = {},
    type = 'json',
    variant,
  }) => {
    const [editor] = useLexicalComposerContext();
    const { fontSize, headerMultiple, lineHeight, marginMultiple, ...restTheme } = theme;
    const rootProps = useMemo(
      () =>
        getEditorRootProps({
          className,
          style,
          theme: { fontSize, headerMultiple, lineHeight, marginMultiple },
          variant,
        }),
      [className, style, variant, fontSize, headerMultiple, marginMultiple, lineHeight],
    );
    const themeStyles = useMemo(() => getMarkdownThemeStyles(markdownOption), [markdownOption]);
    const initialDocumentRef = useRef({ content, documentOptions, type });

    useLayoutEffect(() => {
      editor.registerPlugin(MarkdownPlugin, {});
      editor.registerPlugin(CommonPlugin, {
        // Slugs are computed on the document editor and applied to island headings.
        enableHeadingAnchor: variant !== 'chat',
        markdownOption,
        theme: { ...themeStyles, ...restTheme },
      });
      // restTheme is rebuilt every render; its classes only matter for the first initialization.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [editor, markdownOption, themeStyles, variant]);

    const options = useMemo<EditorVirtualizationOptions>(
      () => ({
        editable,
        estimateBlockHeight,
        overscan,
        preserveCapacity,
        scrollContainer,
        selectionMergeLimit,
        selectionPinLimit,
      }),
      [
        editable,
        estimateBlockHeight,
        overscan,
        preserveCapacity,
        scrollContainer,
        selectionMergeLimit,
        selectionPinLimit,
      ],
    );
    const canvasRef = useRef<HTMLDivElement>(null);
    const anchors = useMemo(() => createHeadingAnchors(editor), [editor]);
    const [recycler, setRecycler] = useState<RecyclerState | null>(null);

    useEffect(() => {
      const canvas = canvasRef.current!;
      // Plugin components register in layout effects, so all are known here, before the
      // document editor is initialized without DOM.
      const unsupported = unsupportedPlugins(editor);
      if (unsupported.length > 0 && !editor.getLexicalEditor()) {
        logger.warn(`Standard surface instead: ${unsupported.join(', ')} cannot run virtualized`);
        onFallback();
        return;
      }
      if (!editor.getLexicalEditor()) {
        // The document editor never gets a root element: it holds the tree, islands render it.
        editor.initNodeEditor();
        const initial = initialDocumentRef.current;
        if (initial.content !== undefined)
          editor.setDocument(initial.type, initial.content, initial.documentOptions);
      }
      const master = editor.getLexicalEditor();
      if (!master) return;
      let controller: EditorRecycler;
      try {
        controller = new EditorRecycler(
          master,
          canvas,
          options,
          islandFactory(editor),
          anchors.anchorOf,
          editor,
        );
      } catch (reason) {
        setRecycler({ error: String(reason) });
        return () => setRecycler(null);
      }
      const locator = createRecyclerBlockLocator(controller, canvas.parentElement!);
      Object.assign(canvas, { virtualEditor: controller });
      const unregister = registerBlockLocator(master, locator);
      setRecycler({ controller, locator });
      // A #slug link to a heading that is not mounted: reveal its block (the browser cannot).
      const followHash = () => {
        const slug = decodeURIComponent(window.location.hash.slice(1));
        const blockId = slug ? anchors.blockOfSlug(slug) : null;
        if (blockId) void locator.reveal(blockId);
      };
      followHash();
      window.addEventListener('hashchange', followHash);
      return () => {
        window.removeEventListener('hashchange', followHash);
        unregister();
        locator.dispose();
        controller.dispose();
        Reflect.deleteProperty(canvas, 'virtualEditor');
        setRecycler(null);
      };
    }, [anchors, editor, onFallback, options]);

    const controller = recycler && 'controller' in recycler ? recycler.controller : null;
    const locator = recycler && 'locator' in recycler ? recycler.locator : null;
    return (
      <div {...rootProps}>
        {recycler && 'error' in recycler && <p role="alert">{recycler.error}</p>}
        <div className={styles.content}>
          <div className={styles.canvas} data-virtual-editor="" ref={canvasRef}>
            {controller && locator && (
              <Contents
                className={cx(commonStyles.editorContent, styles.island)}
                controller={controller}
                editable={editable}
                locator={locator}
              />
            )}
          </div>
        </div>
      </div>
    );
  },
);

VirtualSurface.displayName = 'VirtualSurface';

/**
 * Read-only surface for long documents: the editor in context keeps the whole document without
 * DOM, and only the top-level blocks near the viewport are mounted, each in a recycled island
 * editor. Use it inside `ReactEditor` in place of `ReactPlainText` (see `shouldVirtualize`).
 *
 * Falls back to the standard read-only surface when the document editor has a plugin marked
 * `virtualIsland: 'unsupported'` (YjsPlugin).
 */
const ReactVirtualizedPlainText = memo<ReactVirtualizedPlainTextProps>((props) => {
  const [editor] = useLexicalComposerContext();
  const [fallback, setFallback] = useState(() => unsupportedPlugins(editor).length > 0);
  const onFallback = useCallback(() => setFallback(true), []);
  if (!fallback) return <VirtualSurface {...props} onFallback={onFallback} />;
  const { className, content, markdownOption, style, theme, type = 'json', variant } = props;
  return (
    <>
      <ReactPlainText
        className={className}
        editable={false}
        markdownOption={markdownOption}
        style={style}
        theme={theme}
        variant={variant}
      >
        <ReactEditorContent content={content} type={type} />
      </ReactPlainText>
      <ReactBlockLocatorPlugin />
    </>
  );
});

ReactVirtualizedPlainText.displayName = 'ReactVirtualizedPlainText';

export default ReactVirtualizedPlainText;
