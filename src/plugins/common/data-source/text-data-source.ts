import type { LexicalEditor } from 'lexical';
import { $getRoot, $getSelection } from 'lexical';

import { DataSource } from '@/editor-kernel';
import type { IWriteOptions } from '@/editor-kernel/data-source';
import { INodeHelper } from '@/editor-kernel/inode/helper';
import { setEditorStateAsStored } from '@/editor-kernel/utils';
import { $normalizeNodeIds } from '@/plugins/common/node/node-id';

export default class TextDataSource extends DataSource {
  read(editor: LexicalEditor, data: string) {
    if (typeof data !== 'string') {
      throw new Error('Invalid data type ' + typeof data);
    }
    const lines = data.split(/\n/g);
    const rootNode = INodeHelper.createRootNode();
    lines.forEach((line) => {
      const paragraph = INodeHelper.createParagraph();
      if (line) {
        const textNode = INodeHelper.createTextNode(line);
        INodeHelper.appendChild(paragraph, textNode);
      }
      INodeHelper.appendChild(rootNode, paragraph);
    });

    const editorState = editor.parseEditorState({ root: rootNode } as any, () => {
      $normalizeNodeIds($getRoot());
    });
    setEditorStateAsStored(editor, editorState);
  }

  write(editor: LexicalEditor, options?: IWriteOptions): any {
    if (options?.selection) {
      return editor.getEditorState().read(() => {
        const selection = $getSelection();
        return selection ? selection.getTextContent().replaceAll('\uFEFF', '') : null;
      });
    }
    return editor.getEditorState().read(() => {
      return $getRoot().getTextContent().replaceAll('\uFEFF', '');
    });
  }
}
