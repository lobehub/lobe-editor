import type { CSSProperties } from 'react';

import type { ReactPlainTextProps } from '@/plugins/common/react/type';
import type { IDocumentOptions } from '@/types';

import type { EditorVirtualizationOptions } from '../types';

export interface ReactVirtualizedPlainTextProps extends EditorVirtualizationOptions {
  className?: string;
  /** The document, loaded once on mount when the editor has none yet. */
  content?: unknown;
  /**
   * Options for loading `content`. Defaults to `{ keepId: true }`: the stored node ids are the
   * addresses the block locator, find and anchors use.
   */
  documentOptions?: IDocumentOptions;
  /** @see ReactPlainTextProps.markdownOption */
  markdownOption?: ReactPlainTextProps['markdownOption'];
  style?: CSSProperties;
  /** @see ReactPlainTextProps.theme */
  theme?: ReactPlainTextProps['theme'];
  /** Data source type of `content`. Default 'json'. */
  type?: string;
  /** @see ReactPlainTextProps.variant */
  variant?: ReactPlainTextProps['variant'];
}
