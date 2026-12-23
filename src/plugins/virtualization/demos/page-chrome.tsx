import { BlockPlugin, ReactBlockPlugin, ReactToolbarPlugin, type IEditor } from '@lobehub/editor';
import { useEditorState } from '@lobehub/editor/react';
import { Button, Flexbox } from '@lobehub/ui';
import { BoldIcon, ItalicIcon, StrikethroughIcon, UnderlineIcon } from 'lucide-react';
import { useLayoutEffect } from 'react';

function FormatButtons({ editor }: { editor: IEditor }) {
  const state = useEditorState(editor);
  const items = [
    { active: state.isBold, icon: BoldIcon, key: 'bold', onClick: state.bold },
    { active: state.isItalic, icon: ItalicIcon, key: 'italic', onClick: state.italic },
    { active: state.isUnderline, icon: UnderlineIcon, key: 'underline', onClick: state.underline },
    {
      active: state.isStrikethrough,
      icon: StrikethroughIcon,
      key: 'strikethrough',
      onClick: state.strikethrough,
    },
  ];
  return (
    <Flexbox gap={2} horizontal>
      {items.map((item) => (
        <Button
          aria-label={item.key}
          icon={<item.icon size={14} />}
          key={item.key}
          onClick={item.onClick}
          size="small"
          type={item.active ? 'primary' : 'text'}
        />
      ))}
    </Flexbox>
  );
}

/**
 * The page chrome a long document uses: the floating format toolbar and the block menu. On the
 * virtualized surface the row handles open the block menu, so only BlockPlugin is registered.
 */
export function PageChrome({ editor, virtualized }: { editor: IEditor; virtualized: boolean }) {
  useLayoutEffect(() => {
    if (virtualized) editor.registerPlugin(BlockPlugin);
  }, [editor, virtualized]);
  return (
    <>
      {!virtualized && <ReactBlockPlugin />}
      <ReactToolbarPlugin>
        <FormatButtons editor={editor} />
      </ReactToolbarPlugin>
    </>
  );
}
