import {
  $insertDataTransferForRichText,
  type LexicalClipboardData,
  setLexicalClipboardDataTransfer,
} from '@lexical/clipboard';
import { $generateHtmlFromNodes } from '@lexical/html';
import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_NORMAL,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  COPY_COMMAND,
  CUT_COMMAND,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_LEFT_COMMAND,
  KEY_ARROW_RIGHT_COMMAND,
  KEY_ARROW_UP_COMMAND,
  KEY_BACKSPACE_COMMAND,
  KEY_DELETE_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_ESCAPE_COMMAND,
  type LexicalCommand,
  type LexicalEditor,
  PASTE_COMMAND,
  SELECT_ALL_COMMAND,
} from 'lexical';

import type { EditorRecycler } from './recycler';
import { VIRTUAL_SELECTION_TAG } from './tags';

/** The island's selection covers all of its content (or it has none to select). */
function $islandFullySelected() {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return false;
  const all = $getRoot().getTextContent();
  return all === '' || (!selection.isCollapsed() && selection.getTextContent() === all);
}

/** Attribute on the canvas while the whole document is selected (styles paint every block). */
export const DOCUMENT_SELECTED_ATTRIBUTE = 'data-document-selected';

const clipboardOf = (event: unknown) => (event as ClipboardEvent | null)?.clipboardData ?? null;

/**
 * Select all on a virtualized document: Cmd+A selects the whole document in the document editor,
 * not one island, so copy, cut, delete, typing and paste act on every block, mounted or not.
 * The selection is the document editor's; mounted blocks are painted through the canvas
 * attribute. A caret move, a click or Escape ends it.
 */
export class DocumentSelection {
  active = false;

  constructor(private readonly host: EditorRecycler) {
    host.canvas.addEventListener('pointerdown', this.clear);
    host.canvas.addEventListener('beforeinput', this.onBeforeInput, true);
    host.canvas.addEventListener('compositionstart', this.clear, true);
    // A read-only page: islands take no focus and get no keys; the document handles them.
    document.addEventListener('keydown', this.onReadOnlyKey, true);
    document.addEventListener('copy', this.onReadOnlyCopy, true);
    document.addEventListener('pointerdown', this.onDocumentPointerDown, true);
  }

  private get readOnly() {
    return this.host.options.editable !== true;
  }

  /** The reader's DOM selection or focus is in this page. */
  private ownsDomSelection() {
    const anchor = document.getSelection()?.anchorNode;
    const { canvas } = this.host;
    return (!!anchor && canvas.contains(anchor)) || canvas.contains(document.activeElement);
  }

  /** Cmd+A on a read-only page selects the whole document, not the mounted blocks. */
  private onReadOnlyKey = (event: KeyboardEvent) => {
    if (!this.readOnly || event.key.toLowerCase() !== 'a' || event.shiftKey || event.altKey) return;
    if (!(event.metaKey || event.ctrlKey) || !this.ownsDomSelection()) return;
    event.preventDefault();
    document.getSelection()?.removeAllRanges();
    this.selectAll();
  };

  private onReadOnlyCopy = (event: ClipboardEvent) => {
    if (!this.readOnly || !this.active) return;
    this.copy(event);
  };

  private onDocumentPointerDown = (event: PointerEvent) => {
    if (this.readOnly && !this.host.canvas.contains(event.target as Node)) this.clear();
  };

  /**
   * Text typed while the whole document is selected replaces it. The island keeps a collapsed
   * caret (Cmd+A was not left to the browser), so the browser would insert there natively, with
   * no Lexical command to intercept: input is taken here, before it reaches the island. An IME
   * composition cannot be redirected once started; it ends the document selection instead.
   */
  private onBeforeInput = (event: InputEvent) => {
    if (!this.active || this.host.options.editable !== true) return;
    const type = event.inputType;
    if (!type.startsWith('insert') && !type.startsWith('delete')) return;
    // Paste and drop arrive as their own events (PASTE_COMMAND below).
    if (type === 'insertFromPaste' || type === 'insertFromDrop') return;
    event.preventDefault();
    event.stopPropagation();
    const text = type === 'insertText' || type === 'insertReplacementText' ? event.data : null;
    const paragraph = type === 'insertParagraph' || type === 'insertLineBreak';
    this.edit(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      selection.removeText();
      if (text) selection.insertText(text);
      else if (paragraph) selection.insertParagraph();
    });
  };

  private get master() {
    return this.host.master;
  }

  selectAll() {
    // Active first: listeners of the update (the format toolbar) see the document selected.
    this.active = true;
    this.host.canvas.setAttribute(DOCUMENT_SELECTED_ATTRIBUTE, '');
    this.master.update(
      () => {
        const root = $getRoot();
        root.select(0, root.getChildrenSize());
      },
      { discrete: true, tag: VIRTUAL_SELECTION_TAG },
    );
  }

  /** The document editor's selection already covers the document (an undo restored it): show it. */
  restore() {
    this.active = true;
    this.host.canvas.setAttribute(DOCUMENT_SELECTED_ATTRIBUTE, '');
  }

  clear = () => {
    if (!this.active) return;
    this.active = false;
    this.host.canvas.removeAttribute(DOCUMENT_SELECTED_ATTRIBUTE);
  };

  /** Run `$edit` on the document editor's whole-document selection, then end it. */
  private edit($edit: () => void) {
    this.clear();
    this.master.update(
      () => {
        if ($isRangeSelection($getSelection())) $edit();
      },
      { discrete: true },
    );
  }

  private copy(event: unknown) {
    const clipboardData = clipboardOf(event);
    if (!clipboardData) return false;
    (event as Event).preventDefault();
    setLexicalClipboardDataTransfer(clipboardData, this.documentData());
    return true;
  }

  /**
   * The whole document as clipboard data. Lexical's selection export tests every node against
   * the selection's node list, quadratic in the node count (minutes on a 2000-block page); the
   * whole document needs no slicing, so it is exported directly: Lexical JSON, HTML of every node, and
   * markdown as text/plain (as MarkdownPlugin's copy does) or the plain text.
   */
  private documentData(): LexicalClipboardData {
    const { master } = this;
    const nodes = master.getEditorState().toJSON().root.children;
    let markdown: string | undefined;
    try {
      const value: unknown = this.host.masterKernel?.getDocument('markdown');
      // Without the trailing newline, as MarkdownPlugin copies.
      if (typeof value === 'string') markdown = value.replace(/\r?\n$/, '');
    } catch {
      // No markdown data source registered.
    }
    return {
      'application/x-lexical-editor': JSON.stringify({
        namespace: master._config.namespace,
        nodes,
      }),
      // With no selection Lexical exports every node, without the per-node selection test.
      'text/html': master.read(() => $generateHtmlFromNodes(master, null)),
      'text/plain': markdown ?? master.read(() => $getRoot().getTextContent()),
      ...(markdown === undefined ? {} : { 'text/markdown': markdown }),
    };
  }

  /** The commands an island hands to the document while the whole document is selected. */
  register(editor: LexicalEditor) {
    const editable = () => this.host.options.editable === true;
    const on = <P>(command: LexicalCommand<P>, listener: (payload: P) => boolean) =>
      editor.registerCommand(command, listener, COMMAND_PRIORITY_CRITICAL);
    const prevent = (event: unknown) => (event as Event | null)?.preventDefault?.();
    const removeText = () => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) selection.removeText();
    };
    const end = () => {
      this.clear();
      return false;
    };
    const cleanups = [
      // Below the editor's own select-all (progressive: a table cell, then the table; a
      // collapsible's content), and only once the island's content is already all selected: the
      // first Cmd+A selects the block, as on a short page, the next one the document.
      editor.registerCommand(
        SELECT_ALL_COMMAND,
        (event) => {
          if (!$islandFullySelected()) return false;
          prevent(event);
          this.selectAll();
          return true;
        },
        COMMAND_PRIORITY_NORMAL,
      ),
      on(COPY_COMMAND, (event) => this.active && this.copy(event)),
      on(CUT_COMMAND, (event) => {
        if (!this.active || !editable() || !this.copy(event)) return false;
        this.edit(removeText);
        return true;
      }),
      ...[KEY_BACKSPACE_COMMAND, KEY_DELETE_COMMAND].map((command) =>
        on(command, (event: KeyboardEvent | null) => {
          if (!this.active || !editable()) return false;
          prevent(event);
          this.edit(removeText);
          return true;
        }),
      ),
      on(CONTROLLED_TEXT_INSERTION_COMMAND, (payload) => {
        if (!this.active || !editable()) return false;
        const text = typeof payload === 'string' ? payload : payload.data;
        if (typeof payload !== 'string') payload.preventDefault();
        if (text === null) return false;
        this.edit(() => $getSelection()?.insertText(text));
        return true;
      }),
      on(KEY_ENTER_COMMAND, (event) => {
        if (!this.active || !editable()) return false;
        prevent(event);
        this.edit(() => {
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) return;
          selection.removeText();
          selection.insertParagraph();
        });
        return true;
      }),
      on(PASTE_COMMAND, (event) => {
        const clipboardData = clipboardOf(event);
        if (!this.active || !editable() || !clipboardData) return false;
        prevent(event);
        this.clear();
        // The document editor's paste handlers (markdown, code detection) run first.
        if (this.master.dispatchCommand(PASTE_COMMAND, event)) return true;
        this.edit(() => {
          const selection = $getSelection();
          if (selection) $insertDataTransferForRichText(clipboardData, selection, this.master);
        });
        return true;
      }),
      ...[
        KEY_ARROW_DOWN_COMMAND,
        KEY_ARROW_LEFT_COMMAND,
        KEY_ARROW_RIGHT_COMMAND,
        KEY_ARROW_UP_COMMAND,
        KEY_ESCAPE_COMMAND,
      ].map((command) => on(command, end)),
    ];
    return () => cleanups.forEach((cleanup) => cleanup());
  }

  dispose() {
    this.clear();
    this.host.canvas.removeEventListener('pointerdown', this.clear);
    this.host.canvas.removeEventListener('beforeinput', this.onBeforeInput, true);
    this.host.canvas.removeEventListener('compositionstart', this.clear, true);
    document.removeEventListener('keydown', this.onReadOnlyKey, true);
    document.removeEventListener('copy', this.onReadOnlyCopy, true);
    document.removeEventListener('pointerdown', this.onDocumentPointerDown, true);
  }
}
