import { registerDragonSupport } from '@lexical/dragon';
import { registerHistory } from '@lexical/history';
import { $isListNode } from '@lexical/list';
import type { HeadingTagType } from '@lexical/rich-text';
import {
  $createHeadingNode,
  $createQuoteNode,
  $isHeadingNode,
  $isQuoteNode,
  HeadingNode,
  QuoteNode,
  registerRichText,
} from '@lexical/rich-text';
import { CAN_USE_DOM } from '@lexical/utils';
import type { ElementNode, LexicalEditor, LexicalNode, PointType, RangeSelection } from 'lexical';
import {
  $createLineBreakNode,
  $createParagraphNode,
  $findMatchingParent,
  $getSelection,
  $isElementNode,
  $isLineBreakNode,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_HIGH,
  INSERT_LINE_BREAK_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  ParagraphNode,
  PASTE_COMMAND,
  SELECTION_INSERT_CLIPBOARD_NODES_COMMAND,
  TEXT_TYPE_TO_FORMAT,
  TextNode,
} from 'lexical';

import { INodeHelper } from '@/editor-kernel/inode/helper';
import { KernelPlugin } from '@/editor-kernel/plugin';
import { $clearNodeId } from '@/plugins/common/node/node-id';
import { registerNodeIdNormalization } from '@/plugins/common/node/node-id-normalization';
import { HeadingService } from '@/plugins/common/service/heading-service';
import { IHeadingService } from '@/plugins/common/service/i-heading-service';
import { INodeIdentityService } from '@/plugins/common/service/i-node-identity-service';
import { NodeIdentityService } from '@/plugins/common/service/node-identity-service';
import { ILitexmlService } from '@/plugins/litexml';
import { IMarkdownShortCutService } from '@/plugins/markdown/service/shortcut';
import { isPunctuationChar } from '@/plugins/markdown/utils';
import type { IEditorKernel, IEditorPlugin, IEditorPluginConstructor } from '@/types';

import { registerCommands } from '../command';
import JSONDataSource from '../data-source/json-data-source';
import TextDataSource from '../data-source/text-data-source';
import { CursorNode, registerCursorNode } from '../node/cursor';
import { patchBreakLine, registerBreakLineClick } from '../node/ElementDOMSlot';
import { $isCursorInQuote, $isCursorInTable, createBlockNode, sampleReader } from '../utils';
import { registerMDReader } from './mdReader';
import {
  handleFilePaste,
  handlePlainTextPaste,
  handleVSCodePaste,
  type PasteContext,
  type PasteHandlerConfig,
  runPasteHandlers,
} from './paste-handler';
import { registerProgressiveSelectAll } from './progressive-select-all';
import { registerBlockBackspace, registerLastElement, registerRichKeydown } from './register';

patchBreakLine();

function $isPointAtBlockEnd(point: PointType, block: ElementNode): boolean {
  const pointNode = point.getNode();

  if (point.type === 'text') {
    const textNode = point.getNode();
    if (point.offset !== textNode.getTextContentSize()) {
      return false;
    }
  } else {
    const elementNode = point.getNode();
    if (point.offset !== elementNode.getChildrenSize()) {
      return false;
    }
  }

  let currentNode: LexicalNode = pointNode;
  while (!currentNode.is(block)) {
    if (currentNode.getNextSibling() !== null) {
      return false;
    }
    const parent = currentNode.getParent();
    if (!parent) {
      return false;
    }
    currentNode = parent;
  }

  return true;
}

function $isLastQuoteBlock(block: ElementNode, quoteNode: QuoteNode): boolean {
  if (block.is(quoteNode)) {
    return true;
  }

  let quoteChild: LexicalNode = block;
  let parent = quoteChild.getParent();
  while (parent && !parent.is(quoteNode)) {
    quoteChild = parent;
    parent = quoteChild.getParent();
  }

  return parent !== null && quoteChild.is(quoteNode.getLastChild());
}

function $exitQuoteAtEmptyLineBreak(selection: RangeSelection): boolean {
  if (!selection.isCollapsed()) {
    return false;
  }

  const quoteNode = $findMatchingParent(selection.anchor.getNode(), (node): node is QuoteNode =>
    $isQuoteNode(node),
  );
  if (!quoteNode) {
    return false;
  }

  const block = $findMatchingParent(
    selection.anchor.getNode(),
    (node): node is ElementNode => $isElementNode(node) && !node.isInline(),
  );
  if (
    !block ||
    !$isPointAtBlockEnd(selection.anchor, block) ||
    !$isLastQuoteBlock(block, quoteNode)
  ) {
    return false;
  }

  const trailingLineBreak = block.getLastDescendant();
  if (!$isLineBreakNode(trailingLineBreak)) {
    return false;
  }

  trailingLineBreak.remove();
  if (!block.is(quoteNode) && block.isEmpty()) {
    block.remove();
  }

  const paragraphNode = $createParagraphNode();
  paragraphNode.setDirection(quoteNode.getDirection());
  if (quoteNode.isEmpty()) {
    quoteNode.replace(paragraphNode);
  } else {
    quoteNode.insertAfter(paragraphNode);
  }
  paragraphNode.select();

  return true;
}

export interface CommonPluginOptions extends PasteHandlerConfig {
  /**
   * Give every heading a unique DOM `id` slug derived from its text
   * @default true
   */
  enableHeadingAnchor?: boolean;
  enableHotkey?: boolean;
  /**
   * The editor renders a slice of a larger document (a virtualized document's island): the
   * document-level rules stay with the document editor. Node ids are neither minted nor repaired,
   * no trailing paragraph is added after the last block, and undo history is the document's.
   * @default false
   */
  fragment?: boolean;
  /**
   * Enable/disable markdown shortcuts
   * @default true - most formats enabled, but subscript/superscript are disabled by default
   */
  markdownOption?:
    | boolean
    | {
        bold?: boolean;
        code?: boolean;
        header?: boolean;
        italic?: boolean;
        quote?: boolean;
        strikethrough?: boolean;
        subscript?: boolean;
        superscript?: boolean;
        underline?: boolean;
        underlineStrikethrough?: boolean;
      };
  /**
   * Force paste as plain text, stripping all rich text formatting
   * @default false
   */
  pasteAsPlainText?: boolean;

  theme?: {
    quote?: string;
    textBold?: string;
    textCode?: string;
    textHighlight?: string;
    textItalic?: string;
    textStrikethrough?: string;
    textSubscript?: string;
    textSuperscript?: string;
    textUnderline?: string;
    textUnderlineStrikethrough?: string;
  };
}

export const CommonPlugin: IEditorPluginConstructor<CommonPluginOptions> = class
  extends KernelPlugin
  implements IEditorPlugin<CommonPluginOptions>
{
  static pluginName = 'CommonPlugin';

  public headingService = new HeadingService();

  public identityService = new NodeIdentityService();

  private formats = {
    bold: true,
    header: true,
    italic: true,
    quote: true,
    strikethrough: true,
    subscript: false,
    superscript: false,
  };

  constructor(
    protected kernel: IEditorKernel,
    public config: CommonPluginOptions = {},
  ) {
    super();

    kernel.registerService(INodeIdentityService, this.identityService);
    kernel.registerService(IHeadingService, this.headingService);

    // Parse markdown options and update formats
    const markdownOption = config.markdownOption ?? true;
    if (typeof markdownOption === 'object') {
      this.formats.bold = markdownOption.bold ?? true;
      this.formats.header = markdownOption.header ?? true;
      this.formats.italic = markdownOption.italic ?? true;
      this.formats.quote = markdownOption.quote ?? true;
      this.formats.strikethrough = markdownOption.strikethrough ?? true;
      this.formats.subscript = markdownOption.subscript ?? false;
      this.formats.superscript = markdownOption.superscript ?? false;
    } else if (markdownOption === false) {
      // Disable all formats if markdown is disabled
      this.formats.bold = false;
      this.formats.header = false;
      this.formats.italic = false;
      this.formats.quote = false;
      this.formats.strikethrough = false;
      this.formats.subscript = false;
      this.formats.superscript = false;
    }

    // Register the JSON data source
    kernel.registerDataSource(new JSONDataSource('json'));
    // Register the text data source
    kernel.registerDataSource(new TextDataSource('text'));
    // Register common nodes and themes
    kernel.registerNodes([HeadingNode, QuoteNode, CursorNode]);
    if (config?.theme) {
      kernel.registerThemes({
        quote: config.theme.quote,
        text: {
          bold: config.theme.textBold,
          code: config.theme.textCode,
          highlight: config.theme.textHighlight,
          italic: config.theme.textItalic,
          strikethrough: config.theme.textStrikethrough,
          subscript: config.theme.textSubscript,
          superscript: config.theme.textSuperscript,
          underline: config.theme.textUnderline,
          underlineStrikethrough: config.theme.textUnderlineStrikethrough,
        },
      });
    }
  }

  registerMarkdown(kernel: IEditorKernel) {
    const markdownService = kernel.requireService(IMarkdownShortCutService);
    if (!markdownService) {
      return;
    }

    // Parse markdown options
    const markdownOption = this.config?.markdownOption ?? true;
    const isMarkdownEnabled = markdownOption !== false;

    const breakMark = isMarkdownEnabled ? '\n\n' : '\n';
    const formats = this.formats;

    // Register quote shortcut if enabled
    if (formats.quote) {
      markdownService.registerMarkdownShortCut({
        regExp: /^(>|》)\s/,
        replace: (parentNode, children, _match, isImport) => {
          if (isImport) {
            const previousNode = parentNode.getPreviousSibling();
            if ($isQuoteNode(previousNode)) {
              previousNode.splice(previousNode.getChildrenSize(), 0, [
                $createLineBreakNode(),
                ...children,
              ]);
              parentNode.remove();
              return;
            }
          }

          const node = $createQuoteNode();
          node.append(...children);
          parentNode.replace(node);
          if (!isImport) {
            node.select(0, 0);
          }
        },
        type: 'element',
      });
    }

    // Register header shortcut if enabled
    if (formats.header) {
      markdownService.registerMarkdownShortCut({
        regExp: /^(#{1,6})\s/,
        replace: createBlockNode((match, parentNode) => {
          const tag = ('h' + match[1].length) as HeadingTagType;
          if ($isHeadingNode(parentNode) && parentNode.getTag() === tag) {
            return $createParagraphNode();
          }
          return $createHeadingNode(tag);
        }),
        type: 'element',
      });
    }

    // Register text format shortcuts based on enabled formats
    const textFormatShortcuts = [];

    if (formats.bold) {
      textFormatShortcuts.push(
        {
          format: ['bold'],
          tag: '**',
          type: 'text-format',
        },
        {
          format: ['bold'],
          intraword: false,
          tag: '__',
          type: 'text-format',
        },
      );
    }

    if (formats.strikethrough) {
      textFormatShortcuts.push({
        format: ['strikethrough'],
        tag: '~~',
        type: 'text-format',
      });
    }

    if (formats.italic) {
      textFormatShortcuts.push(
        {
          format: ['italic'],
          tag: '*',
          type: 'text-format',
        },
        {
          format: ['italic'],
          intraword: false,
          tag: '_',
          type: 'text-format',
        },
      );
    }

    if (formats.superscript) {
      textFormatShortcuts.push({
        format: ['superscript'],
        tag: '^',
        type: 'text-format',
      });
    }

    if (formats.subscript) {
      textFormatShortcuts.push({
        format: ['subscript'],
        tag: '~',
        type: 'text-format',
      });
    }

    if (textFormatShortcuts.length > 0) {
      markdownService.registerMarkdownShortCuts(textFormatShortcuts as any);
    }

    markdownService.registerMarkdownWriter('paragraph', (ctx, node) => {
      ctx.wrap('', breakMark);
      let next = node.getNextSibling();
      while ($isParagraphNode(next) && next.isEmpty()) {
        next = next.getNextSibling();
      }
      if ($isListNode(next) && next.getListType() === 'number') {
        // Markdown treats consecutive ordered markers as one list, even across blank lines.
        ctx.addProcessor(
          (before, content, after) =>
            before + content.replace(/^( {0,3}\d{1,9})([.)])(?=[ \t\n]|$)/, '$1\\$2') + after,
        );
      }
    });

    // Register quote writer only if quote format is enabled
    if (formats.quote) {
      markdownService.registerMarkdownWriter('quote', (ctx, node) => {
        if ($isQuoteNode(node)) {
          ctx.wrap('> ', breakMark);
        }
      });
    }

    // Register heading writer only if header format is enabled
    if (formats.header) {
      markdownService.registerMarkdownWriter('heading', (ctx, node) => {
        if ($isHeadingNode(node)) {
          switch (node.getTag()) {
            case 'h1': {
              ctx.wrap('# ', '\n\n');
              break;
            }
            case 'h2': {
              ctx.wrap('## ', '\n\n');
              break;
            }
            case 'h3': {
              ctx.wrap('### ', '\n\n');
              break;
            }
            case 'h4': {
              ctx.wrap('#### ', '\n\n');
              break;
            }
            case 'h5': {
              ctx.wrap('##### ', '\n\n');
              break;
            }
            case 'h6': {
              ctx.wrap('###### ', '\n\n');
              break;
            }
            default: {
              ctx.wrap('', '\n\n');
              break;
            }
          }
        }
      });
    }

    // Register text writer with conditional format handling
    markdownService.registerMarkdownWriter('text', (ctx, node) => {
      if (!$isTextNode(node)) {
        return;
      }
      let parentNode = node.getParent();
      let isInTableCell = false;
      while (parentNode) {
        if (parentNode.getType() === 'tablecell' || parentNode.getType() === 'table-cell-diff') {
          isInTableCell = true;
          break;
        }
        parentNode = parentNode.getParent();
      }
      const isBold = formats.bold && node.hasFormat('bold');
      const isItalic = formats.italic && node.hasFormat('italic');
      const isUnderline = node.hasFormat('underline');
      const isStrikethrough = formats.strikethrough && node.hasFormat('strikethrough');
      const isSuperscript = formats.superscript && node.hasFormat('superscript');
      const isSubscript = formats.subscript && node.hasFormat('subscript');

      if (isBold) {
        ctx.appendLine('**');
      }
      if (isStrikethrough) {
        ctx.appendLine('~~');
      }
      if (isItalic) {
        ctx.appendLine('_');
      }
      if (isUnderline) {
        ctx.appendLine('<ins>');
      }
      if (isSuperscript) {
        ctx.appendLine('^');
      }
      if (isSubscript) {
        ctx.appendLine('~');
      }

      const textContent = node.getTextContent();
      const res = textContent.match(/\s+$/);
      let tailSpace = '';
      if (res) {
        tailSpace = res[0];
      }
      const append = textContent.trimEnd();
      const lastChar = append.at(-1);
      const markdownText = isInTableCell
        ? append.replaceAll('\\', '\\\\').replaceAll('|', '\\|')
        : append;
      ctx.appendLine(markdownText);

      if (isSubscript) {
        ctx.appendLine('~');
      }
      if (isSuperscript) {
        ctx.appendLine('^');
      }
      if (isUnderline) {
        ctx.appendLine('</ins>');
      }
      if (isItalic) {
        ctx.appendLine('_');
      }
      if (isStrikethrough) {
        ctx.appendLine('~~');
      }
      if (isBold) {
        ctx.appendLine('**');
      }

      const closesDelimiter = isBold || isItalic || isStrikethrough || isSuperscript || isSubscript;

      if (tailSpace) {
        ctx.appendLine(tailSpace);
      } else if (closesDelimiter && lastChar && isPunctuationChar(lastChar)) {
        // A closing `**` / `_` right after punctuation only stays right-flanking when whitespace follows.
        ctx.appendLine(' ');
      }
    });

    // Register markdown writer for linebreak nodes (soft line breaks)
    markdownService.registerMarkdownWriter('linebreak', (ctx) => {
      // In markdown, soft line breaks are represented as two spaces followed by a newline
      ctx.appendLine('\n');
    });

    // 注册 markdown reader
    //
    registerMDReader(markdownService);
  }

  onInit(editor: LexicalEditor): void {
    this.register(this.identityService.bindEditor(editor));
    this.register(
      this.headingService.bindEditor(editor, {
        anchors: this.config.enableHeadingAnchor !== false,
      }),
    );
    const fragment = this.config?.fragment === true;
    // A fragment sees one slice: deduplicating ids against it would repair ids that are unique
    // in the document. The document editor mints and repairs them when the slice is written back.
    if (!fragment) this.register(registerNodeIdNormalization(editor));
    this.register(
      editor.registerCommand(
        SELECTION_INSERT_CLIPBOARD_NODES_COMMAND,
        ({ nodes }) => {
          const clearCopiedIds = (node: import('lexical').LexicalNode) => {
            $clearNodeId(node);
            if ($isElementNode(node)) node.getChildren().forEach(clearCopiedIds);
          };
          nodes.forEach(clearCopiedIds);
          return false;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
    );
    this.register(
      this.kernel.registerHighCommand(
        PASTE_COMMAND,
        (event) => {
          if (!(event instanceof ClipboardEvent)) return false;

          const clipboardData = event.clipboardData;
          if (!clipboardData) return false;

          this.kernel.emit('onPaste', event);

          const ctx: PasteContext = {
            clipboardData,
            config: this.config,
            editor,
            event,
          };

          // VS Code paste handling is independent of pasteAsPlainText
          // This ensures code blocks get proper language even in rich text mode
          if (this.config?.pasteVSCodeAsCodeBlock) {
            const result = handleVSCodePaste(ctx);
            if (result === 'handled') {
              return true;
            }
          }

          // If pasteAsPlainText is enabled, run the plain text handlers chain
          if (this.config?.pasteAsPlainText) {
            return runPasteHandlers(ctx, [handleFilePaste, handlePlainTextPaste]);
          }

          return false;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
    );
    // Dragon installs a window-level message listener whose closure captures
    // the editor. Tie it to the root lifecycle so Activity can detach the
    // listener while keeping the same editor/plugins alive for reattachment.
    let dragonCleanup: (() => void) | undefined;
    const clearDragon = () => {
      dragonCleanup?.();
      dragonCleanup = undefined;
    };

    // Kernel root listeners are a no-op for headless editors because headless
    // Lexical instances do not support registerRootListener. This keeps the
    // lifecycle independent of Lexical's private `_headless` implementation
    // detail while still following every DOM root attach/detach.
    this.register(
      this.kernel.registerRootListener((rootElement) => {
        clearDragon();
        if (!rootElement || !CAN_USE_DOM) {
          return;
        }
        dragonCleanup = registerDragonSupport(editor);
      }),
    );
    this.register(clearDragon);

    this.registerClears(
      registerRichText(editor),
      registerProgressiveSelectAll(editor),
      fragment ? () => {} : registerHistory(editor, this.kernel.getHistoryState(), 300),
      registerBlockBackspace(editor),
      registerRichKeydown(editor, this.kernel, {
        enableHotkey: this.config?.enableHotkey,
      }),
      registerCommands(editor),
      registerBreakLineClick(editor),
      registerCursorNode(editor),
      fragment ? () => {} : registerLastElement(editor),
      // Convert soft line breaks (Shift+Enter) to hard line breaks (paragraph breaks)
      // This allows breaking out of code blocks with Shift+Enter
      editor.registerCommand(
        INSERT_LINE_BREAK_COMMAND,
        (selectStart) => {
          // editor.getEditorState().read(() => {
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) {
            return false;
          }

          // Check if cursor is in a table
          const { inCell, inTable } = $isCursorInTable(selection);

          if (inCell) {
            // We're in a table cell, allow normal line break behavior
            return false;
          }

          if (inTable) {
            // We're in a table but not in a cell, prevent line break
            return false;
          }

          // Check if cursor is in a quote
          const inQuote = $isCursorInQuote(selection);

          if (inQuote) {
            if (selectStart !== true && $exitQuoteAtEmptyLineBreak(selection)) {
              return true;
            }

            // We're in a quote block, allow normal line break behavior
            // This preserves line breaks within quotes while maintaining quote formatting
            return false;
          }

          // Not in a table or quote, convert to paragraph break
          editor.update(() => {
            editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined);
          });
          return true; // Prevent default line break behavior
        },
        COMMAND_PRIORITY_HIGH,
      ),
    );

    this.registerMarkdown(this.kernel);
    this.registerLiteXml();
  }

  registerLiteXml() {
    const litexmlService = this.kernel.requireService(ILitexmlService);
    if (!litexmlService) {
      return;
    }

    const formats = this.formats;

    litexmlService.registerXMLWriter(TextNode.getType(), (node, ctx) => {
      const attr = {} as Record<string, string>;
      if ($isTextNode(node)) {
        if (formats.bold && node.hasFormat('bold')) {
          attr['bold'] = 'true';
        }
        if (formats.italic && node.hasFormat('italic')) {
          attr['italic'] = 'true';
        }
        if (node.hasFormat('underline')) {
          attr['underline'] = 'true';
        }
        if (formats.strikethrough && node.hasFormat('strikethrough')) {
          attr['strikethrough'] = 'true';
        }
        if (formats.subscript && node.hasFormat('subscript')) {
          attr['subscript'] = 'true';
        }
        if (formats.superscript && node.hasFormat('superscript')) {
          attr['superscript'] = 'true';
        }
        return ctx.createXmlNode('span', attr, node.getTextContent());
      }
      return false;
    });

    // Register bold readers only if bold format is enabled
    if (formats.bold) {
      litexmlService.registerXMLReader('b', sampleReader.bind(this, TEXT_TYPE_TO_FORMAT['bold']));
      litexmlService.registerXMLReader(
        'strong',
        sampleReader.bind(this, TEXT_TYPE_TO_FORMAT['bold']),
      );
    }

    // Register italic readers only if italic format is enabled
    if (formats.italic) {
      litexmlService.registerXMLReader('i', sampleReader.bind(this, TEXT_TYPE_TO_FORMAT['italic']));
      litexmlService.registerXMLReader(
        'emphasis',
        sampleReader.bind(this, TEXT_TYPE_TO_FORMAT['italic']),
      );
    }

    litexmlService.registerXMLReader(
      'u',
      sampleReader.bind(this, TEXT_TYPE_TO_FORMAT['underline']),
    );
    litexmlService.registerXMLReader(
      'ins',
      sampleReader.bind(this, TEXT_TYPE_TO_FORMAT['underline']),
    );

    litexmlService.registerXMLReader('span', (xmlElement: Element, children: any[]) => {
      const bold = xmlElement.getAttribute('bold');
      const italic = xmlElement.getAttribute('italic');
      const underline = xmlElement.getAttribute('underline');
      const strikethrough = xmlElement.getAttribute('strikethrough');
      const subscript = xmlElement.getAttribute('subscript');
      const superscript = xmlElement.getAttribute('superscript');

      let format = 0;

      if (formats.bold && bold === 'true') {
        format |= TEXT_TYPE_TO_FORMAT['bold'];
      }
      if (formats.italic && italic === 'true') {
        format |= TEXT_TYPE_TO_FORMAT['italic'];
      }
      if (underline === 'true') {
        format |= TEXT_TYPE_TO_FORMAT['underline'];
      }
      if (formats.strikethrough && strikethrough === 'true') {
        format |= TEXT_TYPE_TO_FORMAT['strikethrough'];
      }
      if (formats.subscript && subscript === 'true') {
        format |= TEXT_TYPE_TO_FORMAT['subscript'];
      }
      if (formats.superscript && superscript === 'true') {
        format |= TEXT_TYPE_TO_FORMAT['superscript'];
      }

      children.forEach((child) => {
        if (INodeHelper.isTextNode(child)) {
          child.format = (child.format || 0) | format;
        }
      });

      return children;
    });

    // Register quote writer/reader only if quote format is enabled
    if (formats.quote) {
      litexmlService.registerXMLWriter('quote', (node, ctx) => {
        if ($isQuoteNode(node)) {
          return ctx.createXmlNode('quote', {});
        }
        return false;
      });

      litexmlService.registerXMLReader('quote', (xmlElement: Element, children: any[]) => {
        return INodeHelper.createElementNode(QuoteNode.getType(), {
          children,
        });
      });
    }

    // Register heading writer/reader only if header format is enabled
    if (formats.header) {
      litexmlService.registerXMLWriter('heading', (node, ctx) => {
        if ($isHeadingNode(node)) {
          return ctx.createXmlNode(node.getTag(), {});
        }
        return false;
      });

      const headingTags: HeadingTagType[] = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
      headingTags.forEach((tag) => {
        litexmlService.registerXMLReader(tag, (xmlElement: Element, children: any[]) => {
          return INodeHelper.createElementNode(HeadingNode.getType(), {
            children,
            tag,
          });
        });
      });
    }

    litexmlService.registerXMLWriter(ParagraphNode.getType(), (node, ctx) => {
      return ctx.createXmlNode('p', {});
    });

    litexmlService.registerXMLReader('p', (xmlElement: Element, children: any[]) => {
      return INodeHelper.createElementNode(ParagraphNode.getType(), {
        children,
      });
    });
  }

  destroy(): void {
    // Cleanup logic
    super.destroy();
  }
};
