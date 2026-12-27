import { describe, expect, it } from 'vitest';

import { KernelPlugin } from '../plugin';
import DataSource from '../data-source';
import type { IEditorKernel } from '@/types';

import Editor from '../index';

describe('onBeforeDocumentChange', () => {
  const run = (read: () => void) => {
    const calls: string[] = [];
    class Recorder extends KernelPlugin {
      static pluginName = 'BeforeDocumentChangeRecorder';
      onBeforeDocumentChange(type: string) {
        calls.push(`before:${type}`);
        return () => calls.push('after-write');
      }
      onDocumentChange(type: string) {
        calls.push(`change:${type}`);
      }
    }
    class Source extends DataSource {
      read() {
        calls.push('read');
        read();
      }
    }
    const kernel = Editor.createEditor();
    kernel.registerPlugin(Recorder);
    (kernel as unknown as IEditorKernel).registerDataSource(new Source('probe'));
    kernel.initHeadlessEditor();
    return { calls, kernel };
  };

  it('runs before the write, and its cleanup before onDocumentChange', () => {
    const { calls, kernel } = run(() => {});
    kernel.setDocument('probe', 'x');
    expect(calls).toEqual(['before:probe', 'read', 'after-write', 'change:probe']);
  });

  it('runs the cleanup when the write throws', () => {
    const { calls, kernel } = run(() => {
      throw new Error('bad document');
    });
    expect(() => kernel.setDocument('probe', 'x')).toThrow('bad document');
    expect(calls).toEqual(['before:probe', 'read', 'after-write']);
  });
});
