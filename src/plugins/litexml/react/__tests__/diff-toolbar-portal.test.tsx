import { MotionProvider } from '@lobehub/ui';
import { motion } from 'motion/react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DiffAction,
  LITEXML_DIFFNODE_ALL_COMMAND,
  LITEXML_MODIFY_COMMAND,
  ReactLiteXmlPlugin,
} from '@/plugins/litexml';
import Editor from '@/react/Editor';
import type { IEditor } from '@/types';

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

describe('diff node review toolbar', () => {
  let host: HTMLDivElement;
  let root: Root;
  let errors: unknown[];

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host, {
      onCaughtError: (error) => errors.push(error),
      onUncaughtError: (error) => errors.push(error),
    });
    errors = [];
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const renderEditor = async () => {
    let editor: IEditor | undefined;
    await act(async () => {
      root.render(
        <MotionProvider motion={motion}>
          <Editor
            content={'<root><p id="p1">alpha</p><p id="p2">beta</p><p id="p3">gamma</p></root>'}
            onInit={(next) => {
              editor = next;
            }}
            plugins={[ReactLiteXmlPlugin]}
            type="litexml"
          />
        </MotionProvider>,
      );
    });
    await flush();
    return editor!;
  };

  const stageDiffs = async (editor: IEditor) => {
    await act(async () => {
      editor.dispatchCommand(LITEXML_MODIFY_COMMAND, [
        { action: 'modify', litexml: '<p id="p1">alpha changed</p>' },
        { action: 'remove', id: 'p2' },
      ]);
    });
    await flush();
    expect(host.querySelectorAll('.ne-diff .toolbar > *').length).toBeGreaterThan(0);
  };

  // With Lexical 0.54 the mutation observer evicted the review toolbar React renders into each
  // diff node, so the toolbar was empty and the next unmount made React fail with
  // "removeChild: The node to be removed is not a child of this node".
  it('keeps the React tree when the document is replaced', async () => {
    const editor = await renderEditor();
    await stageDiffs(editor);

    await act(async () => {
      editor.setDocument('text', 'replaced');
    });
    await flush();

    expect(errors).toEqual([]);
    expect(editor.getRootElement()?.isConnected).toBe(true);
    expect(editor.getRootElement()?.textContent).toBe('replaced');
  });

  it('keeps the React tree when all diffs are accepted', async () => {
    const editor = await renderEditor();
    await stageDiffs(editor);

    await act(async () => {
      editor.dispatchCommand(LITEXML_DIFFNODE_ALL_COMMAND, { action: DiffAction.Accept });
    });
    await flush();

    expect(errors).toEqual([]);
    expect(host.querySelectorAll('.ne-diff').length).toBe(0);
    expect(editor.getRootElement()?.textContent).toContain('alpha changed');
  });
});
