import { $createListItemNode, $isListItemNode } from '@lexical/list';
import type { LexicalEditor } from 'lexical';
import {
  $createParagraphNode,
  $getNodeByKey,
  $getSelection,
  $isRangeSelection,
  COMMAND_PRIORITY_CRITICAL,
  KEY_DOWN_COMMAND,
} from 'lexical';

import { KernelPlugin } from '@/editor-kernel/plugin';
import type { IEditorKernel, IEditorPlugin, IEditorPluginConstructor } from '@/types';

import { IBlockMenuService } from '../../block/service';
import { getBlockLocator } from '../../virtualization/locator/registry';
import type { ISlashOption, SlashOptions } from '../service/i-slash-service';
import { ISlashService, SlashService } from '../service/i-slash-service';
import { getQueryTextForSearch, lastIndexOfTrigger, tryToPositionRange } from '../utils/utils';

const SLASH_ADD_LOCK_KEY = '__slash_add_below';

export interface ITriggerContext {
  getRect: () => DOMRect;
  items:
    | Array<ISlashOption>
    | ((
        search: {
          leadOffset: number;
          matchingString: string;
          replaceableString: string;
        } | null,
      ) => Promise<Array<ISlashOption>>);
  lastIndex: number;
  match?: {
    leadOffset: number;
    matchingString: string;
    replaceableString: string;
  } | null;
  trigger: SlashOptions['trigger'];
}

export interface SlashPluginOptions {
  slashOptions?: SlashOptions[];
  triggerClose: () => void;
  triggerOpen: (ctx: ITriggerContext) => void;
}

/** The DOM caret's rect inside `root`, or the root's when the caret does not measure. */
function caretRect(editorWindow: Window, root: HTMLElement | null): DOMRect {
  const selection = editorWindow.getSelection();
  if (root && selection?.rangeCount && root.contains(selection.anchorNode)) {
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    if (rect.width || rect.height) return rect;
    const element =
      selection.anchorNode instanceof Element
        ? selection.anchorNode
        : selection.anchorNode?.parentElement;
    if (element) return element.getBoundingClientRect();
  }
  return root?.getBoundingClientRect() ?? new DOMRect();
}

export const SlashPlugin: IEditorPluginConstructor<SlashPluginOptions> = class
  extends KernelPlugin
  implements IEditorPlugin<SlashPluginOptions>
{
  static readonly pluginName = 'SlashPlugin';

  private service: SlashService | null = null;
  private blockMenuService: IBlockMenuService | null = null;
  private currentSlashTrigger: string | null = null;
  private currentSlashTriggerIndex = -1;
  private manualOpen = false;
  /** This instance opened the menu on screen (editors sharing one menu close only their own). */
  private opened = false;
  private suppressOpen = false;

  constructor(
    protected kernel: IEditorKernel,
    public config?: SlashPluginOptions,
  ) {
    super();
    this.service = new SlashService(kernel);
    kernel.registerService(ISlashService, this.service);
    if (config?.slashOptions) {
      config.slashOptions.forEach((option) => {
        this.service?.registerSlash(option);
      });
    }
  }

  private triggerClose() {
    // Several editors can share one menu (the islands of a virtualized page): one that did not
    // open it leaves it alone.
    const shouldNotifyClose = this.opened || this.currentSlashTrigger !== null || this.manualOpen;
    this.opened = false;

    if (shouldNotifyClose) {
      this.config?.triggerClose?.();
    }
    this.currentSlashTrigger = null;
    this.currentSlashTriggerIndex = -1;
    this.manualOpen = false;
    // After an explicit close, suppress reopening until next typing input
    this.suppressOpen = true;
    // Release the block-menu anchor lock acquired when the add-block button
    // spawned this slash menu (no-op when not held).
    this.blockMenuService?.setMenuLockedContext(SLASH_ADD_LOCK_KEY, null);
  }

  onInit(editor: LexicalEditor): void {
    const blockMenuService = this.kernel.requireService(IBlockMenuService);
    this.blockMenuService = blockMenuService;

    if (blockMenuService) {
      const unregisterAddBlockButton = blockMenuService.registerActionButton({
        icon: 'plus',
        key: SLASH_ADD_LOCK_KEY,
        onClick: (context) => {
          const lexicalEditor = context.editor.getLexicalEditor();
          if (!lexicalEditor) return;

          const slashOptions = this.service?.getSlashOptions('/') || this.config?.slashOptions?.[0];
          if (!slashOptions) return;
          let nextParagraphBlockId: string | null = null;

          lexicalEditor.focus();
          lexicalEditor.update(() => {
            const targetNode = $getNodeByKey(context.blockId);
            if (!targetNode) return;

            let nextNode;
            if ($isListItemNode(targetNode)) {
              // If it's a list item, create another list item
              nextNode = $createListItemNode();
              targetNode.insertAfter(nextNode);
            } else {
              // Otherwise create a paragraph
              nextNode = $createParagraphNode();
              targetNode.insertAfter(nextNode);
            }

            nextNode.selectStart();
            nextParagraphBlockId = nextNode.getKey();
          });

          const fallbackRect = context.blockElement.getBoundingClientRect();
          this.manualOpen = true;
          this.currentSlashTrigger = slashOptions.trigger;
          this.currentSlashTriggerIndex = -1;
          this.opened = true;
          this.config?.triggerOpen({
            getRect: () => {
              if (nextParagraphBlockId) {
                const root = lexicalEditor.getRootElement();
                const paragraphElement = root?.querySelector<HTMLElement>(
                  `[data-block-id="${nextParagraphBlockId}"]`,
                );

                if (paragraphElement) {
                  return paragraphElement.getBoundingClientRect();
                }
              }

              return fallbackRect;
            },
            items: slashOptions.items,
            lastIndex: -1,
            match: null,
            trigger: slashOptions.trigger,
          });
          // Pin the block-menu anchor to the clicked block while the slash
          // menu is open, mirroring the drag-handle dropdown's lock so the
          // action bar does not chase the cursor.
          blockMenuService.setMenuLockedContext(SLASH_ADD_LOCK_KEY, context);
        },
        order: -100,
        title: 'Add block below',
      });

      this.register(unregisterAddBlockButton);
    }

    const rearmOpen = () => {
      this.suppressOpen = false;
      this.manualOpen = false;
    };

    // Re-enable opening on any text the user inserts, not only on keydown: an
    // IME (e.g. on macOS) may commit text, including the trigger, without a
    // keydown Lexical forwards. Capture phase runs before Lexical's own handlers.
    this.register(
      editor.registerRootListener((rootElement, prevRootElement) => {
        prevRootElement?.removeEventListener('beforeinput', rearmOpen, true);
        prevRootElement?.removeEventListener('compositionend', rearmOpen, true);
        rootElement?.addEventListener('beforeinput', rearmOpen, true);
        rootElement?.addEventListener('compositionend', rearmOpen, true);
      }),
    );

    // Reset suppression on typing-related key presses
    this.register(
      editor.registerCommand<KeyboardEvent>(
        KEY_DOWN_COMMAND,
        (event) => {
          if (event.isComposing) return false;
          const key = event.key;
          // Any character input or deletion should re-enable opening. With an
          // IME on, keystrokes arrive as "Process" / keyCode 229.
          if (
            key.length === 1 ||
            key === 'Process' ||
            event.keyCode === 229 ||
            key === 'Backspace' ||
            key === 'Delete'
          ) {
            rearmOpen();
          }
          return false;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
    );

    // An editor taken off the page (a virtualized island whose block went away) still commits
    // its last state as it goes: that must not reopen the menu at a stale query.
    let rooted = false;
    // The caret went to another editable (another island of a virtualized page, which shares
    // the menu): no update here will close it. Focus going nowhere (a click in the menu) keeps it.
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget;
      if (!this.opened || !(next instanceof HTMLElement)) return;
      if (!next.closest('[contenteditable="true"]')) return;
      if (!editor.getRootElement()?.contains(next)) this.triggerClose();
    };
    const detached = () => rooted && !editor.getRootElement();
    this.register(
      editor.registerRootListener((rootElement, prevRootElement) => {
        prevRootElement?.removeEventListener('focusout', onFocusOut);
        rootElement?.addEventListener('focusout', onFocusOut);
        if (rootElement) rooted = true;
        else if (rooted && this.opened) this.triggerClose();
      }),
    );

    this.register(
      editor.registerUpdateListener(() => {
        // A virtualized document's editor has no DOM to anchor the menu to: its island editors,
        // which hold the caret, open and close it.
        if (detached() || getBlockLocator(editor)?.virtual) return;
        editor.getEditorState().read(() => {
          if (!editor.isEditable()) {
            // Trigger close
            this.triggerClose();
            return;
          }

          if (this.manualOpen) {
            return;
          }

          const isComposing = editor.isComposing();
          if (isComposing) {
            // Currently typing, do not handle
            return;
          }
          const editorWindow = editor._window || window;
          // Skip on server side
          if (editorWindow === undefined || !editorWindow.document) {
            return;
          }
          const range = editorWindow.document.createRange();
          const selection = $getSelection();
          const text = getQueryTextForSearch(editor);

          if (
            !$isRangeSelection(selection) ||
            !selection.isCollapsed() ||
            // Do not trigger inside code
            selection.hasFormat('code') ||
            text === null ||
            range === null
          ) {
            this.triggerClose();
            return;
          }

          // If we previously suppressed opening, do not reopen until user types
          if (this.currentSlashTrigger === null && this.suppressOpen) {
            this.triggerClose();
            return;
          }

          let triggerText = this.currentSlashTrigger;
          if (triggerText === null) {
            const resolution = this.service?.resolveTrigger(text);
            if (!resolution) {
              this.triggerClose();
              return;
            }

            triggerText = resolution.trigger;
            this.currentSlashTriggerIndex = resolution.leadOffset;
          }
          const lastIndex = lastIndexOfTrigger(text, triggerText);
          if (lastIndex < this.currentSlashTriggerIndex) {
            this.triggerClose();
            return;
          }
          const slashOptions = this.service?.getSlashOptions(triggerText);

          if (!slashOptions) {
            this.triggerClose();
            return;
          }

          const triggerFn = this.service?.getSlashTriggerFn(triggerText);
          const fuse = this.service?.getSlashFuse(triggerText);
          // Opened from "Add block below" there is no typed trigger (index -1): the query starts at
          // the block's start.
          const isRangePositioned = tryToPositionRange(
            Math.max(0, this.currentSlashTriggerIndex),
            range,
            editorWindow,
          );
          const match = triggerFn?.(text.slice(this.currentSlashTriggerIndex));

          if (!match) {
            this.triggerClose();
            return;
          }

          // Check if there's a space in the current search text that should close the menu
          const searchText = text.slice(this.currentSlashTriggerIndex);
          const hasSpaceAfterTrigger = searchText.includes(' ') && !slashOptions?.allowWhitespace;

          if (hasSpaceAfterTrigger) {
            this.triggerClose();
            return;
          }

          const finalItems =
            fuse && match.matchingString.length > 0
              ? fuse.search(match.matchingString).map((result) => result.item)
              : slashOptions.items;
          if (finalItems.length > 0) {
            this.currentSlashTrigger = triggerText;
            this.opened = true;
            const rootElement = editor.getRootElement();
            this.config?.triggerOpen({
              // A range that could not be placed measures at the page's origin: anchor at the
              // caret (or the editor) instead.
              getRect: () =>
                isRangePositioned
                  ? range.getBoundingClientRect()
                  : caretRect(editorWindow, rootElement),
              items: finalItems,
              lastIndex,
              match,
              trigger: slashOptions.trigger,
            });
            return;
          }
          this.triggerClose();
        });
      }),
    );
  }

  destroy(): void {
    this.blockMenuService?.setMenuLockedContext(SLASH_ADD_LOCK_KEY, null);
    this.blockMenuService = null;
    super.destroy();
  }
};
