import { $getRoot, $isElementNode } from 'lexical';
import { describe, expect, it } from 'vitest';

import Editor from '@/editor-kernel';
import { CommonPlugin } from '@/plugins/common';
import { INodePlugin } from '@/plugins/inode';
import { MarkdownPlugin } from '@/plugins/markdown';
import type { IEditor } from '@/types';

import { ImagePlugin } from '../plugin';

function createEditor(): IEditor {
  const editor = Editor.createEditor();
  editor.registerPlugins([INodePlugin, MarkdownPlugin, CommonPlugin, ImagePlugin]);
  editor.initNodeEditor();
  return editor;
}

/** Top-level blocks as `type(child types)`. */
function outline(editor: IEditor): string[] {
  return editor
    .getLexicalEditor()!
    .getEditorState()
    .read(() =>
      $getRoot()
        .getChildren()
        .map((block) =>
          $isElementNode(block)
            ? `${block.getType()}(${block
                .getChildren()
                .map((child) => child.getType())
                .join(',')})`
            : block.getType(),
        ),
    );
}

describe('markdown images', () => {
  it('reads an image on its own line as a block image', () => {
    const editor = createEditor();
    editor.setDocument('markdown', '![a](https://cdn/a.png)');
    expect(outline(editor)).toEqual(['block-image']);
  });

  it('keeps an image inside a line of text inline', () => {
    const editor = createEditor();
    editor.setDocument('markdown', 'Before ![a](https://cdn/a.png) after.');
    expect(outline(editor)).toEqual(['paragraph(text,image,text)']);
  });
});
