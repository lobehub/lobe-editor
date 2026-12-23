import type { LoroDoc } from 'loro-crdt';
import type { RefObject } from 'react';

import type { LoroAwareness } from '../plugin/awareness';
import type { LoroPluginOptions, LoroProviderFactory } from '../plugin/types';

export interface ReactLoroPluginProps {
  /** Presence store; created by the plugin when omitted. */
  awareness?: LoroAwareness;
  /** Extra presence fields (user id, avatar) peers read from `awarenessData`. */
  awarenessData?: Record<string, unknown>;
  /** Message on every local commit; a getter can follow the signed-in user. */
  commitMessage?: LoroPluginOptions['commitMessage'];
  /** @default '#2563eb' */
  cursorColor?: string;
  /** Where remote cursors render. Defaults to the editor root's parent. */
  cursorsContainerRef?: RefObject<HTMLElement | null>;
  /** The shared document; created by the plugin when omitted. */
  doc?: LoroDoc;
  /** Room id. */
  id: string;
  /**
   * Keep showing this user's caret to peers while the editor is blurred.
   * @default true
   */
  persistCursorOnBlur?: boolean;
  providerFactory: LoroProviderFactory;
  /** @default true */
  shouldBootstrap?: boolean;
  undo?: LoroPluginOptions['undo'];
  /** @default 'Anonymous' */
  username?: string;
}
