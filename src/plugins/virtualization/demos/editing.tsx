import {
  ReactBlockLocatorPlugin,
  ReactEditor,
  ReactEditorContent,
  ReactPlainText,
  ReactVirtualizedPlainText,
  useBlockLocator,
} from '@lobehub/editor';
import { useEditor } from '@lobehub/editor/react';
import { Flexbox, Text } from '@lobehub/ui';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { blockTypes, buildHeavyDocument } from './heavy-document';
import { HeavyPlugins } from './heavy-plugins';
import { PageChrome } from './page-chrome';

const BLOCKS = 2000;
const BLOCK_SELECTOR = '[data-virtual-editor-content] > *, [data-lexical-editor] > *';
const param = (name: string) =>
  typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(name);

/** `lobe-editor-heavy:*` marks: render, initialized, document-loaded, first-content, first-frame, painted. */
function useMarks(
  editor: ReturnType<typeof useEditor>,
  scrollRef: { current: HTMLElement | null },
) {
  useState(() => {
    performance.mark('lobe-editor-heavy:render');
    editor.on('initialized', () => performance.mark('lobe-editor-heavy:initialized'));
    editor.on('documentChange', () => performance.mark('lobe-editor-heavy:document-loaded'));
    return null;
  });
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    let done = false;
    const check = () => {
      if (done || !scroller.querySelector(BLOCK_SELECTOR)) return;
      done = true;
      observer.disconnect();
      performance.mark('lobe-editor-heavy:first-content');
      requestAnimationFrame(() => {
        performance.mark('lobe-editor-heavy:first-frame');
        setTimeout(() => performance.mark('lobe-editor-heavy:painted'));
      });
    };
    const observer = new MutationObserver(check);
    observer.observe(scroller, { childList: true, subtree: true });
    check();
    return () => observer.disconnect();
  }, [scrollRef]);
}

/**
 * An editable 2000-block page shaped like stored documents (code blocks, tables, charts, math,
 * lists, callouts). Type, press Enter, Backspace at a block start, Shift+Arrow across blocks,
 * drag a block by its handle or click it for the block menu, select text for the format toolbar,
 * press Cmd+A to select the whole document, or type "/" for the slash menu. `?mode=standard` renders the same
 * document without virtualization, for comparison.
 */
export default () => {
  const editor = useEditor();
  const [standard] = useState(() => param('mode') === 'standard');
  // `?doc=<url>`: a stored document (JSON) to open instead, for measurement scripts.
  const [source] = useState(() => param('doc'));
  const built = useMemo(() => (source ? null : buildHeavyDocument(BLOCKS)), [source]);
  const [loaded, setLoaded] = useState<unknown>(null);
  useEffect(() => {
    if (!source) return;
    void fetch(source)
      .then((response) => response.json())
      .then(setLoaded);
  }, [source]);
  const content = (built ?? loaded) as ReturnType<typeof buildHeavyDocument> | null;
  const legend = useMemo(
    () =>
      [...(content ? blockTypes(content) : [])]
        .filter(([type]) => ['code', 'table', 'chart', 'list', 'mathBlock', 'image'].includes(type))
        .map(([type, count]) => `${type} ${count}`)
        .join(' · '),
    [content],
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  useMarks(editor, scrollRef);
  // For measurement scripts.
  useEffect(() => {
    Object.assign(window, { __lobeEditorDemo: editor });
  }, [editor]);
  const subscribe = (listener: () => void) => {
    editor.on('initialized', listener);
    return () => editor.off('initialized', listener);
  };
  const read = () => editor.getLexicalEditor();
  const lexical = useSyncExternalStore(subscribe, read, read);
  const locator = useBlockLocator(lexical);
  const [mounted, setMounted] = useState(0);
  const [blocks, setBlocks] = useState(0);
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || !lexical) return;
    let frame = 0;
    // Once a frame, and without serializing the document: this runs on every edit.
    const count = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setMounted(scroller.querySelectorAll(BLOCK_SELECTOR).length);
        const state = lexical.getEditorState();
        setBlocks(state.read(() => (state._nodeMap.get('root') as any).getChildrenSize()));
      });
    };
    const stop = locator?.subscribe(count);
    const stopUpdates = lexical.registerUpdateListener(count);
    count();
    scroller.addEventListener('scroll', count, { passive: true });
    return () => {
      stop?.();
      stopUpdates();
      scroller.removeEventListener('scroll', count);
      cancelAnimationFrame(frame);
    };
  }, [lexical, locator]);

  return (
    <Flexbox gap={12} padding={16} style={{ width: '100%' }}>
      <Flexbox gap={4}>
        <Text data-testid="heavy-count">{`${standard ? 'Standard' : 'Virtualized, editable'} · mounted blocks: ${mounted} / ${blocks}`}</Text>
        <Text type="secondary">{legend}</Text>
      </Flexbox>
      <div
        data-testid="heavy-scroll"
        ref={scrollRef}
        style={{
          border: '1px solid rgba(0,0,0,0.1)',
          height: 640,
          overflowY: 'auto',
          padding: '16px 16px 16px 40px',
        }}
      >
        {content && (
          <ReactEditor editor={editor}>
            {/* Before the slash menu, which adds its "+" button to BlockPlugin's block menu service. */}
            <PageChrome editor={editor} virtualized={!standard} />
            <HeavyPlugins />
            {standard ? (
              <>
                <ReactPlainText>
                  <ReactEditorContent content={content} type="json" />
                </ReactPlainText>
                <ReactBlockLocatorPlugin />
              </>
            ) : (
              <ReactVirtualizedPlainText content={content} editable scrollContainer={scrollRef} />
            )}
          </ReactEditor>
        )}
      </div>
    </Flexbox>
  );
};
