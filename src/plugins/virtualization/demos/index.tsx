import {
  ReactBlockLocatorPlugin,
  ReactEditor,
  ReactEditorContent,
  ReactPlainText,
  ReactHRPlugin,
  ReactListPlugin,
  ReactVirtualizedPlainText,
  shouldVirtualize,
  useBlockLocator,
  useDocumentFind,
} from '@lobehub/editor';
import { useEditor } from '@lobehub/editor/react';
import { Button, Flexbox, Input, Text } from '@lobehub/ui';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

const BLOCKS = 2000;

function buildMarkdown() {
  const blocks: string[] = [];
  for (let i = 0; i < BLOCKS; i++) {
    if (i % 100 === 0) blocks.push(`## Section ${i / 100 + 1}`);
    else if (i % 100 === 1)
      blocks.push(`- Item ${i}.a\n  - Item ${i}.a.1\n  - Item ${i}.a.2\n- Item ${i}.b`);
    else if (i % 37 === 0) blocks.push(`- Item ${i}.a\n- Item ${i}.b\n- Item ${i}.c`);
    else if (i % 53 === 0) blocks.push(`> Quote ${i}: long documents only mount what you can see.`);
    else if (i % 71 === 0) blocks.push('---');
    else
      blocks.push(
        `Paragraph ${i}. ` +
          'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor. '.repeat(
            1 + (i % 4),
          ),
      );
  }
  return blocks.join('\n\n');
}

/** `?mode=standard` renders the same document without virtualization, for comparison. */
const isStandard = () =>
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('mode') === 'standard';

const BLOCK_SELECTOR = '[data-virtual-editor-content] > *, [data-lexical-editor] > *';

/**
 * Performance marks for comparing the surfaces: `lobe-editor-demo:render` when the demo first
 * renders, `lobe-editor-demo:first-content` when the first block is in the page, and
 * `lobe-editor-demo:first-frame` at the next frame after it (the main thread was free to paint).
 */
function useFirstContentMarks(scrollRef: { current: HTMLDivElement | null }) {
  useState(() => performance.mark('lobe-editor-demo:render'));
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    let done = false;
    const check = () => {
      if (done || !scroller.querySelector(BLOCK_SELECTOR)) return;
      done = true;
      observer.disconnect();
      performance.mark('lobe-editor-demo:first-content');
      requestAnimationFrame(() => performance.mark('lobe-editor-demo:first-frame'));
    };
    const observer = new MutationObserver(check);
    observer.observe(scroller, { childList: true, subtree: true });
    check();
    return () => observer.disconnect();
  }, [scrollRef]);
}

export default () => {
  const [standard] = useState(isStandard);
  const editor = useEditor();
  const markdown = useMemo(buildMarkdown, []);
  const scrollRef = useRef<HTMLDivElement>(null);
  useFirstContentMarks(scrollRef);
  const [mounted, setMounted] = useState(0);
  const [query, setQuery] = useState('');
  const subscribeInit = useCallback(
    (listener: () => void) => {
      editor.on('initialized', listener);
      return () => {
        editor.off('initialized', listener);
      };
    },
    [editor],
  );
  const readLexical = () => editor.getLexicalEditor();
  const lexical = useSyncExternalStore(subscribeInit, readLexical, readLexical);
  const locator = useBlockLocator(lexical);
  const find = useDocumentFind(lexical, !!lexical);
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const count = () => setMounted(scroller.querySelectorAll(BLOCK_SELECTOR).length);
    const stop = locator?.subscribe(count);
    count();
    scroller.addEventListener('scroll', count, { passive: true });
    return () => {
      stop?.();
      scroller.removeEventListener('scroll', count);
    };
  }, [locator]);

  return (
    <Flexbox gap={12} padding={16} style={{ width: '100%' }}>
      <Flexbox align="center" gap={8} horizontal wrap="wrap">
        <Text data-testid="virtual-count">
          {`Mounted blocks: ${mounted} / ${lexical ? BLOCKS : 0}`}
        </Text>
        <Button
          onClick={() => {
            const target = lexical?.getEditorState().toJSON().root.children[1500] as
              { $?: { properties?: { nodeId?: string } } } | undefined;
            const id = target?.$?.properties?.nodeId;
            if (id) void locator?.reveal(id, { block: 'center' });
          }}
          size="small"
        >
          Jump to block 1500
        </Button>
        <Input
          onChange={(event) => {
            setQuery(event.target.value);
            find?.setQuery(event.target.value);
          }}
          placeholder="Find in document"
          size="small"
          style={{ width: 200 }}
          value={query}
        />
        <Text type="secondary">
          {find && find.query ? `${find.current + 1} / ${find.total}` : ''}
        </Text>
        <Button onClick={() => find?.move(1)} size="small">
          Next
        </Button>
        <Text type="secondary">{`shouldVirtualize: ${String(shouldVirtualize(lexical?.getEditorState().toJSON()))}`}</Text>
      </Flexbox>
      <div
        data-testid="virtual-scroll"
        ref={scrollRef}
        style={{ border: '1px solid rgba(0,0,0,0.1)', height: 600, overflowY: 'auto', padding: 16 }}
      >
        <ReactEditor editor={editor}>
          <ReactHRPlugin />
          <ReactListPlugin />
          {standard ? (
            <>
              <ReactPlainText editable={false}>
                <ReactEditorContent content={markdown} type="markdown" />
              </ReactPlainText>
              <ReactBlockLocatorPlugin />
            </>
          ) : (
            <ReactVirtualizedPlainText
              content={markdown}
              scrollContainer={scrollRef}
              type="markdown"
            />
          )}
        </ReactEditor>
      </div>
    </Flexbox>
  );
};
