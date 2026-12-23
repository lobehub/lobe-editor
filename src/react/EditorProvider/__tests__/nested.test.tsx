import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import Editor from '@/editor-kernel';
import { useTranslation } from '@/editor-kernel/react/useTranslation';
import EditorComponent from '@/react/Editor';
import type { IEditor } from '@/types';

import { EditorProvider, useEditorContent } from '../index';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function CancelLabel() {
  const t = useTranslation();
  return <span data-testid="cancel">{t('cancel')}</span>;
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('nested EditorProvider', () => {
  it('lets an editor under an inner provider without a locale show the outer locale', async () => {
    const kernel: IEditor = Editor.createEditor();
    await act(async () =>
      root.render(
        <EditorProvider config={{ locale: { cancel: '取消' } }}>
          <EditorProvider>
            <EditorComponent editor={kernel} type="text" content="">
              <CancelLabel />
            </EditorComponent>
          </EditorProvider>
        </EditorProvider>,
      ),
    );
    expect(kernel.t('cancel')).toBe('取消');
    expect(host.querySelector('[data-testid="cancel"]')?.textContent).toBe('取消');
  });

  it('merges the inner config over the outer one, locale keys included', async () => {
    let config: ReturnType<typeof useEditorContent>['config'] | undefined;
    function Probe() {
      config = useEditorContent().config;
      return null;
    }
    await act(async () =>
      root.render(
        <EditorProvider
          config={{ locale: { alert: { note: '注意' } as never, cancel: '取消' }, theme: { a: 1 } }}
        >
          <EditorProvider config={{ locale: { alert: { tip: '提示' } } as never, theme: { b: 2 } }}>
            <Probe />
          </EditorProvider>
        </EditorProvider>,
      ),
    );
    expect(config?.locale).toEqual({ alert: { note: '注意', tip: '提示' }, cancel: '取消' });
    expect(config?.theme).toEqual({ a: 1, b: 2 });
  });
});
