import { registerRichText } from '@lexical/rich-text';
import {
  $createParagraphNode,
  $getRoot,
  $isElementNode,
  createEditor,
  ParagraphNode,
  TextNode,
} from 'lexical';
import { describe, expect, it, vi } from 'vitest';

import { $isCodeMirrorNode, CodeMirrorNode } from '@/plugins/codemirror-block/node/CodeMirrorNode';

import { handleVSCodePaste } from '../plugin/paste-handler';

const vscodeClipboard = (text: string, mode = 'vue') =>
  ({
    getData: (type: string) => {
      if (type === 'text/plain') return text;
      if (type === 'vscode-editor-data') return JSON.stringify({ mode, version: 1 });
      if (type === 'text/html') {
        return `<div style="font-family: Menlo, Monaco, 'Courier New', monospace;"><span>${text}</span></div>`;
      }
      return '';
    },
    items: [],
  }) as unknown as DataTransfer;

const setup = () => {
  const editor = createEditor({
    namespace: 'test',
    nodes: [CodeMirrorNode, ParagraphNode, TextNode],
    onError: (error) => {
      throw error;
    },
  });
  const cleanup = registerRichText(editor);
  editor.update(
    () => {
      const paragraph = $createParagraphNode();
      $getRoot().clear().append(paragraph);
      paragraph.select();
    },
    { discrete: true },
  );
  return { cleanup, editor };
};

const paste = async (editor: ReturnType<typeof setup>['editor'], text: string) => {
  const event = { preventDefault: vi.fn() } as unknown as ClipboardEvent;
  const result = handleVSCodePaste({
    clipboardData: vscodeClipboard(text),
    config: { pasteVSCodeAsCodeBlock: true },
    editor,
    event,
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const children = editor.getEditorState().read(() =>
    $getRoot()
      .getChildren()
      .map((node) => ({
        codeMirror: $isCodeMirrorNode(node),
        lang: $isCodeMirrorNode(node) ? node.lang : undefined,
        text: $isCodeMirrorNode(node) ? node.code : node.getTextContent(),
        type: node.getType(),
        children: $isElementNode(node) ? node.getChildrenSize() : 0,
      })),
  );
  return { children, event, result };
};

describe('handleVSCodePaste', () => {
  it('pastes a single line copied from VS Code as plain text, not a code block', async () => {
    const { cleanup, editor } = setup();
    const { children, event, result } = await paste(editor, 'transformResponseHook');

    expect(result).toBe('handled');
    expect(event.preventDefault).toHaveBeenCalled();
    expect(children.some((child) => child.codeMirror)).toBe(false);
    expect(editor.getEditorState().read(() => $getRoot().getTextContent())).toBe(
      'transformResponseHook',
    );
    cleanup();
  });

  it('drops the line break VS Code adds when a whole line is copied without a selection', async () => {
    const { cleanup, editor } = setup();
    const { children } = await paste(editor, 'const a = 1;\n');

    expect(children.some((child) => child.codeMirror)).toBe(false);
    expect(children).toHaveLength(1);
    expect(editor.getEditorState().read(() => $getRoot().getTextContent())).toBe('const a = 1;');
    cleanup();
  });

  it('still pastes several lines as a code block in the VS Code language', async () => {
    const { cleanup, editor } = setup();
    const code = 'const a = 1;\nconst b = 2;';
    const { children, result } = await paste(editor, code);

    expect(result).toBe('handled');
    const block = children.find((child) => child.codeMirror);
    expect(block?.text).toBe(code);
    expect(block?.lang).toBe('vue');
    cleanup();
  });
});
