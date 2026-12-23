import { $getRoot, $isElementNode, $isTextNode } from 'lexical';
import { describe, expect, it } from 'vitest';

import { VirtualDocument } from '../core/document';
import { $serializeBlock } from '../utils/serialize';
import { createMasterKernel, documentJson } from './fixtures';

function setup(count = 2000) {
  const kernel = createMasterKernel(documentJson(count));
  const editor = kernel.getLexicalEditor()!;
  return { document: new VirtualDocument(editor), editor, kernel };
}

describe('$serializeBlock', () => {
  it('writes a block the way editorState.toJSON() does, node ids included', () => {
    const { editor } = setup(3);
    const blocks = editor.read(() => $getRoot().getChildren().map($serializeBlock));
    expect(blocks).toEqual(editor.getEditorState().toJSON().root.children);
    expect(blocks[1].$?.properties?.nodeId).toBe('b1');
    expect(blocks[1].children?.[0].$?.properties?.nodeId).toBe('b1-t0');
  });
});

describe('VirtualDocument (read-only bridge)', () => {
  it('has one row per top-level block, addressed by its $.properties.nodeId', () => {
    const { document } = setup();
    expect(document.rows).toHaveLength(2000);
    expect(document.rows[0].id).toBe('b0');
    expect(document.rows[1999].id).toBe('b1999');
    expect(document.rows[5].data.children?.[0].text).toBe('Text 5');
    expect(document.rows[5].pool).toBe('paragraph:');
    document.dispose();
  });

  it('refreshes a dirty descendant without serializing unchanged offscreen blocks again', () => {
    const { document, editor } = setup();
    const offscreen = document.rows[1999].data;
    editor.update(
      () => {
        const text = $getRoot().getFirstDescendant();
        if ($isTextNode(text)) text.setTextContent('External edit');
      },
      { discrete: true },
    );
    expect(document.rows[0].data.children?.[0].text).toBe('External edit');
    expect(document.rows[1999].data).toBe(offscreen);
    document.dispose();
  });

  it('follows blocks added and removed, and a whole new document', () => {
    const { document, editor, kernel } = setup(10);
    const changes: number[] = [];
    document.onChange = () => changes.push(document.rows.length);
    editor.update(
      () => {
        const first = $getRoot().getFirstChild();
        if ($isElementNode(first)) first.remove();
      },
      { discrete: true },
    );
    expect(document.rows.map((row) => row.id).slice(0, 2)).toEqual(['b1', 'b2']);
    kernel.setDocument('json', documentJson(3), { keepId: true });
    expect(document.rows.map((row) => row.id)).toEqual(['b0', 'b1', 'b2']);
    expect(changes).toEqual([9, 3]);
    document.dispose();
  });

  it('stops following the editor once disposed', () => {
    const { document, editor } = setup(3);
    document.dispose();
    editor.update(() => $getRoot().getFirstChild()?.remove(), { discrete: true });
    expect(document.rows).toHaveLength(3);
  });
});
