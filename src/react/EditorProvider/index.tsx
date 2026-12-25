'use client';

import { merge } from 'es-toolkit/compat';
import { createContext, type ReactNode, use, useMemo } from 'react';

type LocaleType = typeof import('@/locale').default;

export interface EditorProviderConfig {
  [key: string]: any;
  locale?: Partial<LocaleType>;
  theme?: Record<string, any>;
}

interface EditorContextValue {
  config: EditorProviderConfig;
}

const EditorContext = createContext<EditorContextValue>({
  config: {},
});

export interface EditorProviderProps {
  children: ReactNode;
  config?: EditorProviderConfig;
}

/**
 * A nested provider inherits the nearest parent's config and overrides it key by key (locale and
 * theme are merged deeply), so an app can set the locale once at the top.
 */
export const EditorProvider = ({ children, config = {} }: EditorProviderProps) => {
  const parent = use(EditorContext);
  const value = useMemo<EditorContextValue>(
    () => ({
      config: merge({}, parent.config, config),
    }),
    [parent.config, config],
  );

  return <EditorContext value={value}>{children}</EditorContext>;
};

export const useEditorContent = (): EditorContextValue => {
  return use(EditorContext);
};

EditorProvider.displayName = 'EditorProvider';
