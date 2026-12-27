import {
  INSERT_HEADING_COMMAND,
  INSERT_QUOTE_COMMAND,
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
  ReactMathPlugin,
  ReactSlashOption,
  ReactSlashPlugin,
  ReactTablePlugin,
  ReactVideoPlugin,
} from '@lobehub/editor';

/** The node plugins a page document uses (code blocks, tables, charts, math…) and a slash menu. */
export function HeavyPlugins() {
  return (
    <>
      <ReactListPlugin />
      <ReactHRPlugin />
      <ReactTablePlugin />
      <ReactCodemirrorPlugin />
      <ReactCodePlugin />
      <ReactChartPlugin />
      <ReactMathPlugin />
      <ReactImagePlugin />
      <ReactVideoPlugin />
      <ReactFilePlugin handleUpload={async () => ({ url: '' })} />
      <ReactLinkPlugin />
      <ReactAlertPlugin />
      <ReactCollapsiblePlugin />
      <ReactFootnotePlugin />
      <ReactSlashPlugin>
        <ReactSlashOption
          items={[
            {
              key: 'h1',
              label: 'Heading 1',
              onSelect: (editor) => editor.dispatchCommand(INSERT_HEADING_COMMAND, { tag: 'h1' }),
            },
            {
              key: 'h2',
              label: 'Heading 2',
              onSelect: (editor) => editor.dispatchCommand(INSERT_HEADING_COMMAND, { tag: 'h2' }),
            },
            {
              key: 'quote',
              label: 'Quote',
              onSelect: (editor) => editor.dispatchCommand(INSERT_QUOTE_COMMAND, undefined),
            },
          ]}
          trigger="/"
        />
      </ReactSlashPlugin>
    </>
  );
}
