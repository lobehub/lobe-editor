import {
  ReactAlertPlugin,
  ReactChartPlugin,
  ReactCodemirrorPlugin,
  ReactCodePlugin,
  ReactCollapsiblePlugin,
  ReactDocumentFindPlugin,
  ReactEditor,
  ReactFilePlugin,
  ReactFootnotePlugin,
  ReactHRPlugin,
  ReactImagePlugin,
  ReactLinkPlugin,
  ReactListPlugin,
  ReactLiteXmlPlugin,
  ReactMathPlugin,
  ReactMentionPlugin,
  ReactTablePlugin,
  ReactVideoPlugin,
  ReactVirtualizedPlainText,
  useBlockLocator,
} from '@lobehub/editor';
import { useEditor } from '@lobehub/editor/react';
import { Flexbox, Segmented, Text } from '@lobehub/ui';
import katex from 'katex';
import {
  type FC,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { repeatLongform, prepareLongformSample } from '@/react/Editor/demos/longform/sample';

/** About 3,000 top-level blocks: the long-form sample from the Editor docs, 60 times. */
const COPIES = 60;
const WIDTHS = [1000, 650, 480] as const;
const BLOCK_SELECTOR = '[data-virtual-editor-content] > *';

// Typed FC<void> for the editor's plugin arrays; as JSX it takes no props.
const LiteXmlPlugin = ReactLiteXmlPlugin as unknown as FC;

const upload = async (file: File) => ({ url: URL.createObjectURL(file) });

export default () => {
  const editor = useEditor();
  const content = useMemo(() => repeatLongform(COPIES), []);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number>(1000);
  const [mounted, setMounted] = useState(0);
  const [total, setTotal] = useState(0);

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

  // Turn the sample's placeholders into nodes and pending agent edits once the page loads.
  useEffect(() => {
    const swap = () => {
      const instance = editor.getLexicalEditor();
      if (!instance) return;
      prepareLongformSample(instance);
      setTotal(instance.getEditorState().toJSON().root.children.length);
    };
    swap();
    editor.on('initialized', swap);
    editor.on('documentChange', swap);
    return () => {
      editor.off('initialized', swap);
      editor.off('documentChange', swap);
    };
  }, [editor]);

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
      {/* KaTeX's stylesheet is the host's to load; the editor only renders the markup. */}
      <link
        href={`https://cdn.jsdelivr.net/npm/katex@${katex.version}/dist/katex.min.css`}
        precedence={'default'}
        rel={'stylesheet'}
      />
      <Flexbox align={'center'} gap={12} horizontal wrap={'wrap'}>
        <Segmented
          onChange={(value) => setWidth(Number(value))}
          options={WIDTHS.map((w) => ({ label: `${w}px`, value: String(w) }))}
          value={String(width)}
        />
        <Text data-testid={'longform-virtual-count'} type={'secondary'}>
          {`Mounted blocks: ${mounted} / ${total}`}
        </Text>
        <Text type={'secondary'}>{'⌘F / Ctrl+F: find across all blocks'}</Text>
      </Flexbox>
      <div
        data-testid={'longform-virtual-scroll'}
        lang={'zh-CN'}
        ref={scrollRef}
        style={{ height: 720, maxWidth: width + 32, overflowY: 'auto', padding: 16, width: '100%' }}
      >
        <ReactEditor editor={editor}>
          <LiteXmlPlugin />
          <ReactListPlugin />
          <ReactLinkPlugin />
          <ReactCodePlugin />
          <ReactHRPlugin />
          <ReactTablePlugin />
          <ReactAlertPlugin />
          <ReactImagePlugin />
          <ReactCodemirrorPlugin />
          <ReactMathPlugin />
          <ReactMentionPlugin />
          <ReactFootnotePlugin />
          <ReactChartPlugin />
          <ReactCollapsiblePlugin />
          <ReactVideoPlugin handleUpload={upload} />
          <ReactFilePlugin handleUpload={upload} />
          <ReactVirtualizedPlainText
            content={content}
            scrollContainer={scrollRef}
            type={'markdown'}
          />
          <ReactDocumentFindPlugin container={scrollRef} />
        </ReactEditor>
      </div>
    </Flexbox>
  );
};
