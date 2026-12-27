import { MotionProvider } from '@lobehub/ui';
import { motion } from 'motion/react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HEADING_FOLDED_ATTRIBUTE, HEADING_HIDDEN_ATTRIBUTE } from '@/plugins/common';
import Editor from '@/react/Editor';
import type { IEditor } from '@/types';

const ACTION_SELECTOR = '[data-heading-actions] > *';

describe('heading actions', () => {
  let host: HTMLDivElement;
  let root: Root;
  let writeText: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const renderEditor = (props: Record<string, unknown> = {}) => {
    let editor: IEditor | undefined;
    act(() => {
      root.render(
        <MotionProvider motion={motion}>
          <Editor
            content={'# Getting Started\n\nIntro text\n\n# Getting Started\n\nMore text\n'}
            onInit={(next) => {
              editor = next;
            }}
            type="markdown"
            {...props}
          />
        </MotionProvider>,
      );
    });
    return editor!;
  };

  const hoverHeading = (heading: Element) => {
    act(() => {
      heading.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
  };

  it('gives headings unique ids in the editor', () => {
    renderEditor();
    const headings = host.querySelectorAll('h1');

    expect(headings[0].id).toBe('getting-started');
    expect(headings[1].id).toBe('getting-started-1');
  });

  it('copies the heading link built by getHeadingLink', async () => {
    const getHeadingLink = vi.fn((slug: string) => `https://example.com/page#${slug}`);
    renderEditor({ getHeadingLink });

    hoverHeading(host.querySelectorAll('h1')[1]);
    const buttons = host.querySelectorAll(ACTION_SELECTOR);
    expect(buttons.length).toBe(2);

    await act(async () => {
      (buttons[1] as HTMLElement).click();
    });

    expect(getHeadingLink).toHaveBeenCalledWith('getting-started-1');
    expect(writeText).toHaveBeenCalledWith('https://example.com/page#getting-started-1');
  });

  it('folds and unfolds the section under a heading without changing the document', () => {
    const editor = renderEditor();
    const markdown = editor.getDocument('markdown');
    const json = JSON.stringify(editor.getDocument('json'));

    hoverHeading(host.querySelector('h1')!);
    const foldButton = host.querySelector(ACTION_SELECTOR) as HTMLElement;
    act(() => foldButton.click());

    const paragraphs = host.querySelectorAll('p');
    expect(paragraphs[0].getAttribute(HEADING_HIDDEN_ATTRIBUTE)).toBe('true');
    expect(paragraphs[1].hasAttribute(HEADING_HIDDEN_ATTRIBUTE)).toBe(false);
    expect(editor.getDocument('markdown')).toBe(markdown);
    expect(JSON.stringify(editor.getDocument('json'))).toBe(json);

    act(() => foldButton.click());
    expect(paragraphs[0].hasAttribute(HEADING_HIDDEN_ATTRIBUTE)).toBe(false);
  });

  // Regression: the position was only measured on mouse move, so folding from the
  // toggle drew the folded marker under the toggle until the pointer moved again.
  it('moves the actions past the folded marker as soon as the heading folds', () => {
    const lines = [{ bottom: 32, height: 32, left: 0, right: 100, top: 0, width: 100 }];
    Range.prototype.getClientRects = () =>
      Object.assign([...lines], { item: (index: number) => lines[index] ?? null }) as never;
    const getComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
      if (pseudo === '::after' && (element as Element).getAttribute(HEADING_FOLDED_ATTRIBUTE)) {
        return {
          content: '"…"',
          font: '',
          fontFamily: 'sans-serif',
          fontSize: '24px',
          fontStyle: 'normal',
          fontWeight: '600',
          marginInlineStart: '6px',
        } as never;
      }
      return getComputedStyle(element, pseudo);
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      font: '',
      measureText: () => ({ width: 24 }),
    } as never);

    renderEditor();
    hoverHeading(host.querySelector('h1')!);
    const actions = host.querySelector<HTMLElement>('[data-heading-actions]')!;
    expect(actions.style.left).toBe('100px');

    act(() => (host.querySelector(ACTION_SELECTOR) as HTMLElement).click());

    expect(host.querySelector<HTMLElement>('[data-heading-actions]')!.style.left).toBe('130px');
    vi.restoreAllMocks();
    delete (Range.prototype as Partial<Range>).getClientRects;
  });

  it('can opt out of heading anchors and folding', () => {
    renderEditor({ enableHeadingAnchor: false, enableHeadingFold: false });
    const heading = host.querySelector('h1')!;
    hoverHeading(heading);

    expect(heading.hasAttribute('id')).toBe(false);
    expect(host.querySelector('[data-heading-actions]')).toBeNull();
  });
});
