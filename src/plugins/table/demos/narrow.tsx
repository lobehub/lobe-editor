import { ReactTablePlugin } from '@lobehub/editor';
import { Editor, useEditor } from '@lobehub/editor/react';
import type { FC } from 'react';

const content = `| 方案 | 语言 | 渲染方式 | 热更新 | 适合 |
| --- | --- | --- | --- | --- |
| React Native | TypeScript | 原生组件 | 支持 | 已有 React 团队 |
| Flutter | Dart | 自绘引擎 Impeller | 不支持 | 要求各端 UI 一致 |
| Kotlin Multiplatform | Kotlin | 原生 UI / Compose | 不支持 | 只共享业务逻辑 |
| Capacitor | TypeScript | WebView | 支持 | Web 团队快速出包 |

| 月份 | 活跃用户 | 新增用户 | 次日留存 | 会话数 |
| --- | --: | --: | --: | --: |
| 1 月 | 18,420 | 2,310 | 41.2% | 96,310 |
| 2 月 | 19,105 | 2,488 | 42.0% | 101,220 |
| 3 月 | 20,330 | 2,902 | 43.5% | 109,870 |
| 4 月 | 21,012 | 2,651 | 42.8% | 112,400 |
| 5 月 | 22,480 | 3,120 | 44.1% | 121,930 |
| 6 月 | 23,915 | 3,366 | 44.9% | 130,210 |
| 7 月 | 24,770 | 3,012 | 43.7% | 133,840 |
| 8 月 | 25,630 | 3,254 | 44.6% | 139,120 |
`;

const Pane: FC<{ width: number }> = ({ width }) => {
  const editor = useEditor();

  return (
    <div style={{ flex: 'none', maxWidth: '100%', width }}>
      <div style={{ fontSize: 12, marginBottom: 8, opacity: 0.6 }}>{width}px</div>
      <Editor content={content} editor={editor} plugins={[ReactTablePlugin]} type="markdown" />
    </div>
  );
};

export default () => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 32 }}>
    <Pane width={360} />
    <Pane width={720} />
  </div>
);
