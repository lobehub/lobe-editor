import {
  ReactAlertPlugin,
  ReactChartPlugin,
  ReactCodemirrorPlugin,
  ReactCodePlugin,
  ReactCollapsiblePlugin,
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
} from '@lobehub/editor';
import { Editor, useEditor } from '@lobehub/editor/react';
import { Flexbox, Segmented, Text } from '@lobehub/ui';
import katex from 'katex';
import { useEffect, useState } from 'react';

import { LONGFORM_MARKDOWN, prepareLongformSample } from './longform/sample';

const WIDTHS = [1000, 650, 480] as const;

const upload = async (file: File) => ({ url: URL.createObjectURL(file) });

/**
 * Every block and inline node on one long page, in Chinese with English terms. 1000px and 650px
 * use the article layout (650px is a page with a side panel open), 480px the panel layout.
 */
export default () => {
  const editor = useEditor();
  const [width, setWidth] = useState<number>(1000);

  // Turn the sample's placeholders into nodes and pending agent edits once the page loads.
  useEffect(() => {
    const swap = () => {
      const lexical = editor.getLexicalEditor();
      if (lexical) prepareLongformSample(lexical);
    };
    swap();
    editor.on('initialized', swap);
    editor.on('documentChange', swap);
    return () => {
      editor.off('initialized', swap);
      editor.off('documentChange', swap);
    };
  }, [editor]);

  return (
    <Flexbox gap={16} style={{ boxSizing: 'border-box', padding: 16, width: '100%' }}>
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
        <Text type={'secondary'}>
          {width >= 560 ? 'article layout' : 'panel layout'}, container width {width}px
        </Text>
      </Flexbox>
      <div
        data-testid={'longform-editor'}
        lang={'zh-CN'}
        style={{ maxWidth: width, width: '100%' }}
      >
        <Editor
          content={LONGFORM_MARKDOWN}
          editor={editor}
          plugins={[
            ReactLiteXmlPlugin,
            ReactListPlugin,
            ReactLinkPlugin,
            ReactCodePlugin,
            ReactHRPlugin,
            ReactTablePlugin,
            ReactAlertPlugin,
            ReactImagePlugin,
            ReactCodemirrorPlugin,
            ReactMathPlugin,
            ReactMentionPlugin,
            ReactFootnotePlugin,
            ReactChartPlugin,
            ReactCollapsiblePlugin,
            Editor.withProps(ReactVideoPlugin, { handleUpload: upload }),
            Editor.withProps(ReactFilePlugin, { handleUpload: upload }),
          ]}
          type={'markdown'}
        />
      </div>
    </Flexbox>
  );
};
