'use client';

import { cx } from '@lobehub/ui';
import { COMMAND_PRIORITY_EDITOR, KEY_DOWN_COMMAND } from 'lexical';
import {
  Children,
  type CompositionEvent,
  type FocusEvent,
  memo,
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { LexicalErrorBoundary } from '@/editor-kernel/react/LexicalErrorBoundary';
import { useLexicalComposerContext } from '@/editor-kernel/react/react-context';
import { useDecorators } from '@/editor-kernel/react/useDecorators';
import { MarkdownPlugin } from '@/plugins/markdown/plugin';

import { CommonPlugin } from '../plugin';
import { getCommonCSSVariables } from './cssVariables';
import { getEditorVariantAttribute } from './documentScope';
import HeadingActions from './HeadingActions';
import Placeholder from './Placeholder';
import { getMarkdownThemeStyles, styles } from './style';
import type { ReactPlainTextProps } from './type';

// Keep memo: Core editor rendering layer with complex event handling and decorator management
const ReactPlainText = memo<ReactPlainTextProps>(
  ({
    style,
    children,
    theme = {},
    onChange,
    editable,
    className,
    variant,
    enableHotkey = true,
    enablePasteMarkdown = true,
    autoFormatMarkdown = true,
    markdownOption = true,
    pasteAsPlainText = false,
    pasteMarkdownAutoConvertThreshold,
    pasteVSCodeAsCodeBlock = true,
    onKeyDown,
    onFocus,
    onBlur,
    autoFocus,
    onPressEnter,
    onCompositionStart,
    onCompositionEnd,
    onContextMenu,
    onTextChange,
    enableHeadingAnchor,
    enableHeadingFold,
    getHeadingLink,
  }) => {
    const isChat = variant === 'chat';
    const headingAnchor = enableHeadingAnchor ?? !isChat;
    const headingFold = enableHeadingFold ?? !isChat;
    const { fontSize, headerMultiple, lineHeight, marginMultiple, ...restTheme } = theme;
    const editorContainerRef = useRef<HTMLDivElement>(null);
    const [editor] = useLexicalComposerContext();
    const decorators = useDecorators(editor, LexicalErrorBoundary);

    const styleFontSize = style?.fontSize;
    const styleLineHeight = style?.lineHeight;
    const cssVariables = useMemo(
      () =>
        getCommonCSSVariables(
          variant,
          { fontSize, headerMultiple, lineHeight, marginMultiple },
          { fontSize: styleFontSize, lineHeight: styleLineHeight },
        ),
      [
        variant,
        fontSize,
        headerMultiple,
        marginMultiple,
        lineHeight,
        styleFontSize,
        styleLineHeight,
      ],
    );

    const computedThemeStyles = useMemo(
      () => getMarkdownThemeStyles(markdownOption),
      [markdownOption],
    );
    const [isInitialized, setIsInitialized] = useState(false);

    const {
      props: { type, content, placeholder, lineEmptyPlaceholder },
    } = Children.only(children);
    const initialDocumentRef = useRef({ content, type });
    const editableRef = useRef(editable);
    editableRef.current = editable;

    useLayoutEffect(() => {
      editor.registerPlugin(MarkdownPlugin, {
        autoFormatMarkdown,
        enablePasteMarkdown,
        pasteMarkdownAutoConvertThreshold,
      });
      editor.registerPlugin(CommonPlugin, {
        enableHeadingAnchor: headingAnchor,
        enableHotkey,
        markdownOption,
        pasteAsPlainText,
        pasteVSCodeAsCodeBlock,
        theme: restTheme ? { ...computedThemeStyles, ...restTheme } : computedThemeStyles,
      });
    }, [
      editor,
      enableHotkey,
      headingAnchor,
      enablePasteMarkdown,
      autoFormatMarkdown,
      markdownOption,
      pasteAsPlainText,
      pasteMarkdownAutoConvertThreshold,
      pasteVSCodeAsCodeBlock,
      restTheme,
      computedThemeStyles,
    ]);

    useEffect(() => {
      const container = editorContainerRef.current;
      if (!container) {
        return;
      }

      const lexicalEditor = editor.getLexicalEditor();
      if (!lexicalEditor) {
        // Initialize the editor
        editor.setRootElement(container, editableRef.current);

        // Set initial document content only once
        editor.setDocument(initialDocumentRef.current.type, initialDocumentRef.current.content);
        setIsInitialized(true);
      } else if (editor.getRootElement() !== container) {
        // React Activity cleans up effects while hiding a subtree. Reattach
        // the existing Lexical editor instead of reinitializing plugins/state.
        editor.setRootElement(container, editableRef.current);
      }

      return () => {
        if (editor.getRootElement() === container) {
          editor.setRootElement(null);
        }
      };
    }, [editor]);

    useEffect(() => {
      // The attach effect above can initialize the kernel during the same
      // commit. Keep this dependency so a first render that observes no
      // Lexical editor retries after setRootElement() succeeds. Activity also
      // re-runs passive effects on reveal, which rebinds this listener after a
      // reversible root detach.
      if (!isInitialized) {
        return;
      }

      const lexicalEditor = editor.getLexicalEditor();
      if (!lexicalEditor) {
        return;
      }

      // Track previous content for onTextChange comparison
      let previousContent: string | undefined;

      return lexicalEditor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
        // Always trigger onChange for any update
        onChange?.(editor);

        // Only trigger onTextChange when content actually changes
        if (onTextChange && (dirtyElements.size > 0 || dirtyLeaves.size > 0)) {
          const currentContent = JSON.stringify(editor.getDocument(type));
          if (previousContent === undefined) {
            // First update after initialization
            previousContent = currentContent;
          } else if (currentContent !== previousContent) {
            // Content has actually changed
            previousContent = currentContent;
            onTextChange(editor);
          }
        }
      });
    }, [editor, isInitialized, type, onChange, onTextChange]);

    useEffect(() => {
      if (!isInitialized) return;
      if (typeof editable === 'boolean') {
        editor.setEditable(editable);
      }
    }, [editor, isInitialized, editable]);

    useEffect(() => {
      if (editor && onPressEnter) {
        return editor.registerHighCommand(
          KEY_DOWN_COMMAND,
          (event) => {
            if (event.key === 'Enter' && !event.isComposing && onPressEnter({ editor, event })) {
              event.preventDefault();
              return true; // Indicate that the event has been handled
            }

            //
            if (onKeyDown?.({ editor, event })) {
              event.preventDefault();
              return true; // Indicate that the event has been handled
            }

            return false; // Allow other handlers to process the event
          },
          COMMAND_PRIORITY_EDITOR,
        );
      }
    }, [editor, onPressEnter, onKeyDown]);

    useEffect(() => {
      if (autoFocus && editorContainerRef.current) {
        editorContainerRef.current.focus();
      }
    }, [autoFocus]);

    const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
      onBlur?.({ editor, event });
    };

    const handleCompositionEnd = (event: CompositionEvent<HTMLDivElement>) => {
      onCompositionEnd?.({ editor, event });
    };

    const handleCompositionStart = (event: CompositionEvent<HTMLDivElement>) => {
      onCompositionStart?.({ editor, event });
    };

    const handleContextMenu = (event: MouseEvent<HTMLDivElement>) => {
      onContextMenu?.({ editor, event });
    };

    const handleFocus = (event: FocusEvent<HTMLDivElement>) => {
      onFocus?.({ editor, event });
    };

    return (
      <div
        className={cx(styles.root, isChat ? styles.variant : styles.documentVariant, className)}
        data-lobe-editor-variant={getEditorVariantAttribute(variant)}
        style={{
          ...cssVariables,
          ...style,
        }}
      >
        <div
          className={styles.editorContent}
          contentEditable={editable ?? true}
          onBlur={handleBlur}
          onCompositionEnd={handleCompositionEnd}
          onCompositionStart={handleCompositionStart}
          onContextMenu={handleContextMenu}
          onFocus={handleFocus}
          ref={editorContainerRef}
        />
        <Placeholder lineEmptyPlaceholder={lineEmptyPlaceholder} style={style}>
          {placeholder}
        </Placeholder>
        {(headingAnchor || headingFold) && (
          <HeadingActions
            enableCopyLink={headingAnchor}
            enableFold={headingFold}
            getHeadingLink={getHeadingLink}
          />
        )}
        {decorators}
      </div>
    );
  },
);

ReactPlainText.displayName = 'ReactPlainText';

export default ReactPlainText;
