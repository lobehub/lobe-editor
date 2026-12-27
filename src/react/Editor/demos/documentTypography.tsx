import {
  ReactAlertPlugin,
  ReactCodemirrorPlugin,
  ReactCodePlugin,
  ReactHRPlugin,
  ReactImagePlugin,
  ReactLinkPlugin,
  ReactListPlugin,
  ReactTablePlugin,
} from '@lobehub/editor';
import { Editor, useEditor } from '@lobehub/editor/react';
import { LexicalRenderer } from '@lobehub/editor/renderer';
import { Flexbox, Segmented, Text } from '@lobehub/ui';
import type { SerializedEditorState } from 'lexical';
import { useState } from 'react';

const content = `# Document typography

The default variant picks one of two document layouts from the width of the editor itself. At 560px and wider it uses the **article** layout: 16px body text on a 1.75 line height. Narrower editors, such as a side panel, use the **panel** layout with 14px body text.

## Headings use their own scale

Every heading level has its own size, weight and spacing: more room above a heading than below it, so a heading stays with the text it introduces.

### A third-level heading

Paragraphs are separated by 1.25em in the article layout. Inline \`code\`, [links](https://lobehub.com) and *emphasis* keep the body rhythm.

> A quote has a thin bar and no background, so it reads as part of the text.

- Lists keep their markers
- Nested items work as before
  - Like this one

---

| Plan | Seats | Price |
| --- | ---: | ---: |
| Free | 1 | 0.00 |
| Pro | 10 | 120.00 |
| Team | 250 | 3,480.00 |

> [!NOTE]
> A callout has no tint, only a coloured bar on its leading edge.

> [!WARNING]
> Each alert type keeps its own colour.

#### Fourth level

\`\`\`ts
const layout = width >= 560 ? 'article' : 'panel';
\`\`\`
`;

const WIDTHS = [1000, 480] as const;
type Variant = 'default' | 'chat';

export default () => {
  const editor = useEditor();
  const [width, setWidth] = useState<number>(1000);
  const [variant, setVariant] = useState<Variant>('default');
  const [json, setJson] = useState<SerializedEditorState | null>(null);

  return (
    <Flexbox gap={16} style={{ boxSizing: 'border-box', padding: 16, width: '100%' }}>
      <Flexbox align={'center'} gap={12} horizontal wrap={'wrap'}>
        <Segmented
          onChange={(value) => setWidth(Number(value))}
          options={WIDTHS.map((w) => ({ label: `${w}px`, value: String(w) }))}
          value={String(width)}
        />
        <Segmented
          onChange={(value) => setVariant(value as Variant)}
          options={[
            { label: 'default', value: 'default' },
            { label: 'chat', value: 'chat' },
          ]}
          value={variant}
        />
        <Text type={'secondary'}>
          Container width {width}px, variant {variant}
        </Text>
      </Flexbox>
      <div data-testid={'document-editor'} style={{ maxWidth: width, width: '100%' }}>
        <Editor
          content={content}
          editor={editor}
          onInit={(instance) =>
            setJson(instance.getDocument('json') as unknown as SerializedEditorState)
          }
          plugins={[
            ReactListPlugin,
            ReactLinkPlugin,
            ReactCodePlugin,
            ReactHRPlugin,
            ReactTablePlugin,
            ReactAlertPlugin,
            ReactImagePlugin,
            ReactCodemirrorPlugin,
          ]}
          type={'markdown'}
          variant={variant}
        />
      </div>
      <Text strong>LexicalRenderer (read-only)</Text>
      <div data-testid={'document-renderer'} style={{ maxWidth: width, width: '100%' }}>
        {json && <LexicalRenderer value={json} variant={variant} />}
      </div>
    </Flexbox>
  );
};
