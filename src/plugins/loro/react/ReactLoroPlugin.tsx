'use client';

import {
  $getSelection,
  $isRangeSelection,
  BLUR_COMMAND,
  COMMAND_PRIORITY_EDITOR,
  FOCUS_COMMAND,
  type LexicalEditor,
} from 'lexical';
import type { FC } from 'react';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import { useLexicalEditor } from '@/editor-kernel/react';
import { useLexicalComposerContext } from '@/editor-kernel/react/react-context';
import { ICodemirrorEditLockService } from '@/plugins/codemirror-block/service';
import { getBlockLocator, watchBlockLocator } from '@/plugins/virtualization/locator/registry';

import { LoroPlugin } from '../plugin';
import type { LoroUserState } from '../plugin/awareness';
import { encodePosition, type LexicalPoint, type LoroPosition } from '../plugin/utils/positions';
import { ILoroService, type LoroPluginState } from '../service';
import { createLoroCodemirrorEditLockProvider } from './codemirrorEditLockProvider';
import { syncLoroCursorPositions } from './cursors';
import type { ReactLoroPluginProps } from './type';

const DEFAULT_CURSOR_COLOR = '#2563eb';
const DEFAULT_USERNAME = 'Anonymous';
const CURSOR_OVERLAY_Z_INDEX = 1;

const samePoint = (a: LexicalPoint | null, b: LexicalPoint | null) =>
  a === b || (!!a && !!b && a.key === b.key && a.offset === b.offset && a.type === b.type);

function useLoroState(editorReady: boolean, signal: number): LoroPluginState | null {
  const [editor] = useLexicalComposerContext();
  const [state, setState] = useState<LoroPluginState | null>(null);
  useEffect(() => {
    if (!editorReady) return;
    return editor.requireService(ILoroService)?.subscribe(setState);
  }, [editor, editorReady, signal]);
  return state;
}

/**
 * The Loro counterpart of `ReactYjsPlugin`: registers `LoroPlugin`, publishes this
 * user's caret and selection as Loro presence, renders remote cursors with the same DOM
 * as the Yjs plugin, and backs the CodeMirror edit lock with presence.
 */
export const ReactLoroPlugin: FC<ReactLoroPluginProps> = ({
  awareness,
  awarenessData,
  commitMessage,
  cursorColor = DEFAULT_CURSOR_COLOR,
  cursorsContainerRef,
  doc,
  id,
  persistCursorOnBlur = true,
  providerFactory,
  shouldBootstrap,
  undo,
  username = DEFAULT_USERNAME,
}) => {
  const [editor] = useLexicalComposerContext();
  const [lexicalEditor, setLexicalEditor] = useState<LexicalEditor | null>(null);
  const [signal, setSignal] = useState(0);
  const state = useLoroState(!!lexicalEditor, signal);

  useLayoutEffect(() => {
    editor.registerPlugin(LoroPlugin, {
      awareness,
      commitMessage,
      doc,
      id,
      providerFactory,
      shouldBootstrap,
      undo,
    });
    setSignal((value) => value + 1);
  }, [editor, awareness, commitMessage, doc, id, providerFactory, shouldBootstrap, undo]);

  useLexicalEditor((activeEditor) => {
    setLexicalEditor(activeEditor);
    return () => setLexicalEditor(null);
  }, []);

  // Publish name, color and focus; keep the caret across blur so peers still see it.
  useEffect(() => {
    if (!lexicalEditor || !state) return;
    const { awareness: presence } = state;
    const local = presence.getLocalState();
    presence.setLocalState({
      anchorPos: local?.anchorPos ?? null,
      awarenessData: { ...awarenessData },
      color: cursorColor,
      focusPos: local?.focusPos ?? null,
      focusing:
        persistCursorOnBlur ||
        (typeof document !== 'undefined' &&
          document.activeElement === lexicalEditor.getRootElement()),
      name: username,
    } satisfies LoroUserState);
  }, [awarenessData, cursorColor, lexicalEditor, persistCursorOnBlur, state, username]);

  // This editor's selection, as positions that survive concurrent edits.
  useEffect(() => {
    if (!lexicalEditor || !state?.binding) return;
    const { awareness: presence, binding } = state;
    let anchor: LexicalPoint | null = null;
    let focus: LexicalPoint | null = null;
    const publish = () => {
      const points = lexicalEditor.getEditorState().read(() => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) return null;
        const toPoint = (point: typeof selection.anchor): LexicalPoint => ({
          key: point.key,
          offset: point.offset,
          type: point.type,
        });
        return { anchor: toPoint(selection.anchor), focus: toPoint(selection.focus) };
      });
      if (!points) {
        if (persistCursorOnBlur) return;
        if (anchor === null && focus === null) return;
      } else if (samePoint(points.anchor, anchor) && samePoint(points.focus, focus)) {
        return;
      }
      anchor = points?.anchor ?? null;
      focus = points?.focus ?? null;
      const local = presence.getLocalState();
      if (!local) return;
      const encode = (point: LexicalPoint | null): LoroPosition | null =>
        point ? encodePosition(binding, point) : null;
      presence.setLocalState({ ...local, anchorPos: encode(anchor), focusPos: encode(focus) });
    };
    publish();
    return lexicalEditor.registerUpdateListener(publish);
  }, [lexicalEditor, persistCursorOnBlur, state]);

  useEffect(() => {
    if (!lexicalEditor || !state) return;
    const setFocus = (focusing: boolean) => {
      if (!focusing && persistCursorOnBlur) return false;
      state.awareness.setLocalStateField('focusing', focusing);
      return false;
    };
    const unregisterFocus = lexicalEditor.registerCommand(
      FOCUS_COMMAND,
      () => setFocus(true),
      COMMAND_PRIORITY_EDITOR,
    );
    const unregisterBlur = lexicalEditor.registerCommand(
      BLUR_COMMAND,
      () => setFocus(false),
      COMMAND_PRIORITY_EDITOR,
    );
    return () => {
      unregisterFocus();
      unregisterBlur();
    };
  }, [lexicalEditor, persistCursorOnBlur, state]);

  useEffect(() => {
    if (!lexicalEditor || !state?.binding) return;
    return editor
      .requireService(ICodemirrorEditLockService)
      ?.registerProvider(createLoroCodemirrorEditLockProvider(state));
  }, [editor, lexicalEditor, state]);

  useEffect(() => {
    if (!state) return;
    const leave = () => state.awareness.setLocalState(null);
    window.addEventListener('beforeunload', leave);
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('beforeunload', leave);
      window.removeEventListener('pagehide', leave);
    };
  }, [state]);

  if (!lexicalEditor || !state?.binding) return null;

  return (
    <LoroCursors
      cursorsContainerRef={cursorsContainerRef}
      lexicalEditor={lexicalEditor}
      state={state}
    />
  );
};

function LoroCursors({
  cursorsContainerRef,
  lexicalEditor,
  state,
}: {
  cursorsContainerRef?: ReactLoroPluginProps['cursorsContainerRef'];
  lexicalEditor: LexicalEditor;
  state: LoroPluginState;
}) {
  const [defaultContainer, setDefaultContainer] = useState<HTMLElement | null>(null);
  const [overlay, setOverlay] = useState<HTMLElement | null>(null);
  const host = cursorsContainerRef?.current || defaultContainer || document.body;

  useLayoutEffect(() => {
    if (cursorsContainerRef?.current) return;
    const place = () => {
      const rootElement = lexicalEditor.getRootElement();
      // A virtualized document renders in islands inside the locator's container.
      const virtual = getBlockLocator(lexicalEditor)?.virtual
        ? getBlockLocator(lexicalEditor)!.container
        : null;
      setDefaultContainer(rootElement?.parentElement || rootElement || virtual || document.body);
    };
    place();
    return watchBlockLocator(lexicalEditor, place);
  }, [cursorsContainerRef, lexicalEditor]);

  // Re-place carets on every frame, as the Yjs plugin does, so scrolling and reflow
  // never leave them behind.
  useEffect(() => {
    if (!overlay) return;
    const render = () => syncLoroCursorPositions(state, overlay);
    state.awareness.on('update', render);
    const unregister = lexicalEditor.registerUpdateListener(render);
    let frame = window.requestAnimationFrame(function loop() {
      render();
      frame = window.requestAnimationFrame(loop);
    });
    return () => {
      state.awareness.off('update', render);
      unregister();
      window.cancelAnimationFrame(frame);
    };
  }, [lexicalEditor, overlay, state]);

  return useMemo(
    () =>
      createPortal(
        <div
          ref={setOverlay}
          style={{
            height: 0,
            left: 0,
            pointerEvents: 'none',
            position: 'absolute',
            top: 0,
            width: 0,
            zIndex: CURSOR_OVERLAY_Z_INDEX,
          }}
        />,
        host,
      ),
    [host],
  );
}
