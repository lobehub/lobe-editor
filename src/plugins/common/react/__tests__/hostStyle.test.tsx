import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import Editor from '@/react/Editor';
import { LexicalRenderer } from '@/renderer/LexicalRenderer';

const emptyState = {
  root: {
    children: [
      { children: [], direction: null, format: '', indent: 0, type: 'paragraph', version: 1 },
    ],
    direction: null,
    format: '',
    indent: 0,
    type: 'root',
    version: 1,
  },
} as any;

// A host that sizes a document editor through `style` must size its text,
// not only the placeholder that receives the same inline style.
describe('host style on a document editor', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const renderRoot = (props: Record<string, unknown>) => {
    act(() => root.render(<Editor content="" type="text" {...props} />));
    return host.querySelector<HTMLElement>('[data-lobe-editor-variant]')!;
  };

  it('pins font size and line height from style.fontSize / style.lineHeight', () => {
    const el = renderRoot({ style: { fontSize: 13, lineHeight: 1.5 } });
    expect(el.style.getPropertyValue('--common-font-size')).toBe('13px');
    expect(el.style.getPropertyValue('--common-line-height')).toBe('1.5');
  });

  it('leaves the chat variables alone', () => {
    const el = renderRoot({ style: { fontSize: 13 }, variant: 'chat' });
    expect(el.style.getPropertyValue('--common-font-size')).toBe('14px');
  });

  it('applies the same rule to LexicalRenderer', () => {
    const html = renderToStaticMarkup(
      <LexicalRenderer style={{ fontSize: '0.8125rem' }} value={emptyState} />,
    );
    expect(html).toContain('--common-font-size:0.8125rem');
  });
});
