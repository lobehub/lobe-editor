import {
  $isListItemNode,
  $isListNode,
  ListItemNode,
  ListNode,
  registerList,
  registerListStrictIndentTransform,
} from '@lexical/list';
import { $getNearestNodeOfType } from '@lexical/utils';
import type { LexicalEditor } from 'lexical';
import { $isParagraphNode, $isRootNode } from 'lexical';

import { INodeHelper } from '@/editor-kernel/inode/helper';
import { KernelPlugin } from '@/editor-kernel/plugin';
import { ILitexmlService } from '@/plugins/litexml';
import { IMarkdownShortCutService } from '@/plugins/markdown/service/shortcut';
import type { IEditorKernel, IEditorPlugin, IEditorPluginConstructor } from '@/types';
import { cx } from '@/utils/cx';

import { listReplace, ORDERED_LIST_REGEX } from '../utils';
import { registerCheckList } from './checkList';
import { registerListCommands } from './registry';

const UNORDERED_LIST_REGEX = /^(\s*)[*+-]\s/;
const CHECK_LIST_REGEX = /^(\s*)(?:-\s)?\s?(\[(\s|x)?])\s/i;

export interface ListPluginOptions {
  enableHotkey?: boolean;
  theme?: string;
}

export const ListPlugin: IEditorPluginConstructor<ListPluginOptions> = class
  extends KernelPlugin
  implements IEditorPlugin<ListPluginOptions>
{
  static pluginName = 'ListPlugin';

  constructor(
    protected kernel: IEditorKernel,
    public config?: ListPluginOptions,
  ) {
    super();
    // Register the list nodes
    kernel.registerNodes([ListNode, ListItemNode]);
    // Register themes for list nodes
    kernel.registerThemes({
      // Define themes for list nodes here
      list: {
        checklist: 'editor_listItemCheck',
        listitem: 'editor_listItem',
        listitemChecked: 'editor_listItemChecked',
        listitemUnchecked: 'editor_listItemUnchecked',
        nested: {
          listitem: 'editor_listItemNested',
        },
        ol: cx('editor_listOrdered', config?.theme),
        olDepth: [
          'editor_listOrdered dp1',
          'editor_listOrdered dp2',
          'editor_listOrdered dp3',
          'editor_listOrdered dp4',
          'editor_listOrdered dp5',
        ],
        ul: cx('editor_listUnordered', config?.theme),
      },
    });
  }

  onInit(editor: LexicalEditor): void {
    this.register(registerList(editor));
    this.register(registerCheckList(editor));
    this.register(registerListStrictIndentTransform(editor));
    this.register(
      registerListCommands(editor, this.kernel, {
        enableHotkey: this.config?.enableHotkey,
      }),
    );
    this.registerMarkdown();
    this.registerLiteXml();
  }

  registerLiteXml() {
    const litexmlService = this.kernel.requireService(ILitexmlService);
    if (!litexmlService) {
      return;
    }

    litexmlService.registerXMLWriter(ListNode.getType(), (node, ctx) => {
      if ($isListNode(node)) {
        const tagName = node.getListType() === 'number' ? 'ol' : 'ul';
        const attributes: { [key: string]: string } = {};
        if (node.getListType() === 'number' && node.getStart() !== 1) {
          attributes.start = node.getStart().toString();
        }
        if (node.getListType() === 'check') {
          attributes.type = 'check';
        }
        return ctx.createXmlNode(tagName, attributes);
      }
      return false;
    });

    litexmlService.registerXMLWriter(ListItemNode.getType(), (node, ctx) => {
      if ($isListItemNode(node)) {
        const child = node.getFirstChild();
        if (
          child?.getType() === 'diff' &&
          'diffType' in child &&
          child.diffType === 'listItemRemove'
        ) {
          return { lines: [] };
        }
        const parent = node.getParent();
        if ($isListNode(parent) && parent.getListType() === 'check') {
          return ctx.createXmlNode('li', { checked: node.getChecked() ? 'true' : 'false' });
        }
        return ctx.createXmlNode('li');
      }
      return false;
    });

    litexmlService.registerXMLReader('ol', (xmlNode, children) => {
      return INodeHelper.createElementNode('list', {
        children,
        direction: 'ltr',
        format: '',
        indent: 0,
        listType: 'number',
        start: xmlNode.getAttribute('start')
          ? parseInt(xmlNode.getAttribute('start') as string, 10)
          : 1,
        tag: 'ol',
        version: 1,
      });
    });
    litexmlService.registerXMLReader('ul', (xmlNode, children) => {
      const isCheck = xmlNode.getAttribute('type') === 'check';
      return INodeHelper.createElementNode('list', {
        children,
        direction: 'ltr',
        format: '',
        indent: 0,
        listType: isCheck ? 'check' : 'bullet',
        start: 1,
        tag: 'ul',
        version: 1,
      });
    });
    litexmlService.registerXMLReader('li', (xmlNode, children) => {
      const checked = xmlNode.getAttribute('checked');
      return INodeHelper.createElementNode('listitem', {
        checked: checked === null ? undefined : checked === 'true',
        children,
        direction: 'ltr',
        format: '',
        indent: 0,
        type: 'listitem',
        version: 1,
      });
    });
  }

  registerMarkdown() {
    const markdownService = this.kernel.requireService(IMarkdownShortCutService);
    if (!markdownService) {
      return;
    }
    markdownService.registerMarkdownShortCut({
      regExp: UNORDERED_LIST_REGEX,
      replace: listReplace('bullet'),
      type: 'element',
    });

    markdownService.registerMarkdownShortCut({
      regExp: ORDERED_LIST_REGEX,
      replace: listReplace('number'),
      type: 'element',
    });

    markdownService.registerMarkdownShortCut({
      regExp: CHECK_LIST_REGEX,
      replace: listReplace('check'),
      type: 'element',
    });

    markdownService.registerMarkdownWriter(ListNode.getType(), (ctx, node) => {
      if ($isListNode(node)) {
        const parent = node.getParent();
        const previousSibling = node.getPreviousSibling();
        let prefix = $isListItemNode(parent) && previousSibling ? '\n' : '';
        if ($isRootNode(parent) && node.getListType() === 'number') {
          let previous = previousSibling;
          while ($isParagraphNode(previous) && previous.isEmpty()) {
            previous = previous.getPreviousSibling();
          }
          if ($isListNode(previous) && previous.getListType() === 'number') {
            // A blank line alone does not separate ordered lists in Markdown.
            prefix = '\n<!-- -->\n\n';
          }
        }
        ctx.wrap(prefix, '\n');
      }
    });

    const getLevel = (node: ListNode | null): number => {
      if (!node) return 0;
      if ($isRootNode(node.getParent())) {
        return 0;
      }
      const parent = node.getParent();
      if (!parent) {
        return 0;
      }
      const parentList = $getNearestNodeOfType(parent, ListNode);
      return parentList ? getLevel(parentList) + 1 : 0;
    };

    markdownService.registerMarkdownWriter(ListItemNode.getType(), (ctx, node) => {
      const parent = node.getParent();
      if ($isListItemNode(node) && $isListNode(parent)) {
        const child = node.getFirstChild();
        if (
          child?.getType() === 'diff' &&
          'diffType' in child &&
          child.diffType === 'listItemRemove'
        ) {
          return true;
        }
        if ($isListNode(node.getFirstChild())) {
          return;
        }
        const level = getLevel(parent);
        const prefix = '    '.repeat(level);
        switch (parent.getListType()) {
          case 'bullet': {
            ctx.wrap(prefix + '- ', '\n');
            break;
          }
          case 'number': {
            ctx.wrap(`${prefix}${node.getValue()}. `, '\n');
            break;
          }
          case 'check': {
            ctx.wrap(`${prefix}- [${node.getChecked() ? 'x' : ' '}] `, '\n');
            break;
          }
          default: {
            break;
          }
        }
      }
    });

    markdownService.registerMarkdownReader('list', (node, children) => {
      const isCheck =
        node.children?.[0]?.type === 'listItem' && typeof node.children?.[0]?.checked === 'boolean';
      let start = node.start || 1;
      return INodeHelper.createElementNode('list', {
        children: children.map((v) => {
          if (v.type === 'listitem') {
            // @ts-expect-error not error
            v.value = start;
            // @ts-expect-error not error
            if (v.children?.[0]?.type !== 'list') {
              start++;
            }
          }
          return v;
        }),
        direction: 'ltr',
        format: '',
        indent: 0,
        listType: isCheck ? 'check' : node.ordered ? 'number' : 'bullet',
        start: node.start || 1,
        tag: node.ordered ? 'ol' : 'ul',
        version: 1,
      });
    });

    markdownService.registerMarkdownReader('listItem', (node, children, index) => {
      return children.map((v) => {
        if (v.type === 'paragraph') {
          return INodeHelper.createElementNode('listitem', {
            checked: typeof node.checked === 'boolean' ? node.checked : undefined,
            // @ts-expect-error not error
            children: v.children,
            direction: 'ltr',
            format: '',
            indent: 0,
            type: 'listitem',
            value: index + 1,
            version: 1,
          });
        } else if (v.type === 'code' && Array.isArray((v as { children?: unknown }).children)) {
          // A fenced code block indented under a list item. A list item cannot hold a block, and
          // Lexical 0.54 lifts the block's children into the item, which would leave
          // code-highlight tokens outside a code block. Keep the code as one text node, as
          // earlier versions did.
          const code = ((v as { children: Array<{ text?: string; type: string }> }).children ?? [])
            .map((child) => (child.type === 'linebreak' ? '\n' : (child.text ?? '')))
            .join('');
          return INodeHelper.createElementNode('listitem', {
            children: [INodeHelper.createTextNode(code)],
            direction: 'ltr',
            format: '',
            indent: 0,
            type: 'listitem',
            value: index + 1,
            version: 1,
          });
        } else if (v.type === 'list') {
          return INodeHelper.createElementNode('listitem', {
            children: [v],
            direction: 'ltr',
            format: '',
            indent: 0,
            type: 'listitem',
            value: index + 1,
            version: 1,
          });
        }
        // keep node unchanged
        return v;
      });
    });
  }
};
