import { $getNodeId } from '@/plugins/common/node/node-id';
import { $createFileNode } from '@/plugins/file/node/FileNode';
import { $createLinkBlockCardNode } from '@/plugins/link/node/LinkBlockCardNode';
import { $createLinkCardNode } from '@/plugins/link/node/LinkCardNode';
import { $createLinkIframeNode } from '@/plugins/link/node/LinkIframeNode';
import {
  LITEXML_APPLY_COMMAND,
  LITEXML_INSERT_COMMAND,
  LITEXML_REMOVE_COMMAND,
} from '@/plugins/litexml/command/symbols';
import { $createMentionNode } from '@/plugins/mention/node/MentionNode';
import {
  $getRoot,
  $isElementNode,
  $isTextNode,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';

/**
 * A long-form page with every block and inline node the editor ships, written
 * the way real pages are: Chinese prose with English terms, numbers and units,
 * full-width punctuation, plus an English-only section. Used by the document
 * typography demo and, repeated, by the virtualization demo.
 *
 * Mentions, files and link cards have no Markdown reader, and agent edits are made by commands,
 * so the text carries `{{kind:…}}` placeholders and marked paragraphs that
 * `prepareLongformSample` turns into nodes and pending edits after the Markdown loads.
 */
const section = (part: string, id: string) => `# 中英文混排长文样例${part} Long-form sample

LobeHub 的页面编辑器支持 Markdown、LiteXML 和 Loro 协同，单页上限是 512 KiB（约 80% 时提醒）。这一段刻意不在中英文之间加空格：在React 19里用useState管理状态，版本号v2.3.12，大小10MiB，比例80%，日期2026年12月25日。

这一段在中英文之间加了空格：在 React 19 里用 useState 管理状态，版本号 v2.3.12，大小 10 MiB，比例 80%。很长的英文单词和链接：https://github.com/lobehub/lobe-editor/pull/259/files#diff-0123456789abcdef 以及 supercalifragilisticexpialidocious、internationalization。

## 行内格式 Inline formatting

正文里有 **粗体 Bold**、*斜体 Italic*、~~删除线 Strike~~、\`inline code 行内代码\`、[链接 Link](https://lobehub.com)、行内公式 $E = mc^2$ 和脚注[^note${id}]。数字 1,234,567.89 与百分比 99.9% 使用等宽数字时更整齐。

提及和文件也是行内节点：{{mention:Lobe}} 把这份文档交给了 {{mention:Page Agent}}，附件是 {{file:排版规范 Typography.pdf|245760}}。

## 标点 Punctuation

标点挤压测试：“引号”（括号）、《书名号》——破折号……省略号！？「直角引号」『双直角引号』，句末标点。English punctuation "quotes", (parentheses) and an em dash — in Latin text — stays Western.

## 标题层级 Headings

### 三级标题 Heading 3：协同房间 Room

#### 四级标题 Heading 4：单人编辑兜底

##### 五级标题 Heading 5：worker 线程

###### 六级标题 Heading 6：附注 Notes

### 带 \`inline code\` 和[链接](https://lobehub.com)的标题 Heading with code and link

## 一个很长的二级标题，用来观察换行后的行高是否合适：当标题超过一行时 Long heading wraps onto a second line

标题之后的第一段从顶部开始，紧贴它的标题。

## 列表 Lists

- 无序列表第一项：Unordered item one
- 第二项，带有很长的文字，用来观察换行后的缩进是否与第一行文字对齐，这一行会很长很长很长很长很长很长很长很长很长。
  - 嵌套列表 Nested item
    - 第三层 Third level
- 第三项 Item three

1. 有序列表第一项 Ordered one
2. 第二项 Ordered two
   1. 嵌套的有序列表 Nested ordered
   2. 第二个嵌套项 Second nested
      - 有序里的无序 Bullet inside ordered
3. 第三项 Ordered three

从 9 开始编号的有序列表 A list that starts at nine：

9. 第九项 Ninth item
10. 两位数序号 two digits
11. 第十一项 eleven

- [ ] 待办事项 Todo item
- [x] 已完成事项 Done item
  - [ ] 嵌套的待办 Nested todo
- [ ] 带 \`code\` 和 **粗体** 的待办

## 引用与提示 Quotes and alerts

> 引用块 Blockquote：设计的价值在于“确定性”。This is a quoted English sentence that should wrap naturally inside the quote bar.
>
> 第二段引用 Second paragraph of the quote.
>
> - 引用里的列表 A list inside a quote
> - 第二项 Second item
>
> > 嵌套引用 Nested quote：引用中的引用。

> [!NOTE]
> 提示 Note：中文和 English 混排的提示。
>
> - 提示里的列表 A list inside an alert
> - 第二项，带 \`code\`

> [!TIP]
> 技巧 Tip：按 \`Cmd + /\` 打开命令面板。

> [!IMPORTANT]
> 重要 Important：超过 110% 后页面不能再变大。

> [!WARNING]
> 警告 Warning：旧客户端只会看到“保存失败”。

> [!CAUTION]
> 注意 Caution：开关打开后不要回滚到旧版本。

## 代码 Code

\`\`\`ts
// 代码块 Code block：中文注释
const limit = 512 * 1024; // 512 KiB
export function isBlocked(bytes: number) {
  return bytes > limit * 1.1;
}
\`\`\`

\`\`\`bash
pnpm install && bun run dev
# 一行很长的命令，用来观察代码块的横向滚动 A very long line to check horizontal scrolling in code blocks
bunx vitest run --silent='passed-only' src/plugins/common/react/__tests__/documentLayout.test.ts src/plugins/table src/plugins/virtualization
\`\`\`

\`\`\`mermaid
flowchart LR
  A[编辑器 Editor] --> B{超过 512 KiB?}
  B -- 否 No --> C[保存 Save]
  B -- 是 Yes --> D[提醒 Warn]
\`\`\`

## 表格 Tables

| 套餐 Plan | 每页上限 Limit | 价格 Price | 说明 Notes |
| :--- | ---: | ---: | :--- |
| 免费版 Free | 512 KiB | 0.00 | 超过 110% 后不能再变大 |
| Pro | 8 MiB | 120.00 | 适合长文档 long documents，以及一段很长的说明，用来观察单元格里的换行 |
| Max | 10 MiB | 3,480.00 | — |

| 格式 Format | 居中 Center | 示例 Example |
| :--- | :---: | :--- |
| 行内代码 | \`code\` | \`useState\` 管理状态 |
| 链接与粗体 | [LobeHub](https://lobehub.com) | **粗体 Bold** 和 *斜体* |
| 公式 | $a^2+b^2=c^2$ | 勾股定理 Pythagoras |

| 一 | 二 | 三 | 四 | 五 | 六 | 七 | 八 | 九 | 十 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 很宽的表格 Wide table | 第二列 Column two | 第三列 Column three | 第四列 Column four | 第五列 Column five | 第六列 Column six | 第七列 Column seven | 第八列 Column eight | 第九列 Column nine | 第十列 Column ten |

## 公式 Math

$$
\\int_{0}^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}
$$

## 图表 Chart

\`\`\`chart
{ "version": 1, "type": "bar", "x": "plan", "series": ["limit"], "data": [{ "plan": "Free", "limit": 0.5 }, { "plan": "Pro", "limit": 8 }, { "plan": "Max", "limit": 10 }] }
\`\`\`

## 图片与视频 Image and video

行内图片 Inline image ![图标 icon](https://lobehub.com/favicon.ico) 和文字在同一行。

![葡萄柚切片 Grapefruit](https://interactive-examples.mdn.mozilla.net/media/cc0-images/grapefruit-slice-332-332.jpg "图片说明 Image caption")

<video src="https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4" title="视频说明 Video caption" style="width: 75%" controls></video>

## 链接卡片 Link cards

行内链接卡片 Inline card：{{link-card:lobe-editor}}，和文字在同一行。

{{link-block-card:https://lobehub.com|LobeHub|面向团队的 AI 工作空间 An AI workspace for teams}}

{{link-iframe:https://example.com|Example Domain}}

## AI 修改 Agent edits

这一段会被 AI 改写。This paragraph is rewritten by the agent.

这一段会被 AI 删除。This paragraph is removed by the agent.

AI 会在这一段后面插入新内容。The agent inserts a paragraph after this one.

## 折叠块 Collapsible

<details open>
<summary>展开查看细节 Show details</summary>

折叠块里的正文 Body inside a collapsible block，包含 **格式** 和 \`code\`。

</details>

## An English section

Typography matters for readability, especially when Chinese and English share a line. This section is English only, so its headings keep their tighter tracking and the body reads at the same measure. The quick brown fox jumps over the lazy dog; numbers such as 3.14159 and dates like 2026-12-25 sit on the baseline.

---

最后一段：分隔线之后的正文。The end.

[^note${id}]: 脚注内容 Footnote with **inline** formatting.
`;

/** One copy of the long-form page. */
export const LONGFORM_MARKDOWN = section('', '1');

/**
 * `copies` copies of the page, each with its own part number and footnote id,
 * for documents long enough to need the virtualized surface.
 */
export const repeatLongform = (copies: number) =>
  Array.from({ length: copies }, (_, index) =>
    section(` · 第 ${index + 1} 部分`, String(index + 1)),
  ).join('\n');

const SAMPLE_FILE_URL = 'https://lobehub.com/typography.pdf';
const SAMPLE_CARD_URL = 'https://github.com/lobehub/lobe-editor';

const INLINE_PLACEHOLDER = /\{\{(mention|file|link-card):([^}]+)\}\}/;
const BLOCK_PLACEHOLDER = /^\{\{(link-block-card|link-iframe):([^}]+)\}\}$/;

const $inlineNode = (kind: string, value: string): LexicalNode => {
  const [first, second] = value.split('|');
  switch (kind) {
    case 'mention': {
      return $createMentionNode(first);
    }
    case 'file': {
      return $createFileNode(first, SAMPLE_FILE_URL, Number(second), 'uploaded');
    }
    default: {
      return $createLinkCardNode({ title: first, url: SAMPLE_CARD_URL });
    }
  }
};

const $replaceInline = (node: LexicalNode) => {
  if ($isElementNode(node)) {
    for (const child of node.getChildren()) $replaceInline(child);
    return;
  }
  if (!$isTextNode(node)) return;

  let text = node;
  let match = INLINE_PLACEHOLDER.exec(text.getTextContent());
  while (match) {
    const [whole, kind, value] = match;
    const parts = text.splitText(match.index, match.index + whole.length);
    const target = match.index === 0 ? parts[0] : parts[1];
    const rest = match.index === 0 ? parts[1] : parts[2];
    target.replace($inlineNode(kind, value));
    if (!rest) break;
    text = rest;
    match = INLINE_PLACEHOLDER.exec(text.getTextContent());
  }
};

const $replaceBlocks = () => {
  for (const block of $getRoot().getChildren()) {
    const match = BLOCK_PLACEHOLDER.exec(block.getTextContent().trim());
    if (!match) continue;
    const [, kind, value] = match;
    const [url, title, description] = value.split('|');
    block.replace(
      kind === 'link-iframe'
        ? $createLinkIframeNode({ src: url, title, url })
        : $createLinkBlockCardNode({ description, title, url }),
    );
  }
};

const EDIT_MARKERS = {
  insertAfter: 'AI 会在这一段后面插入新内容。',
  remove: '这一段会被 AI 删除。',
  rewrite: '这一段会被 AI 改写。',
};

/** Ids of the paragraphs the sample's pending agent edits act on, by the text they start with. */
const $editTargets = () => {
  const targets: Partial<Record<keyof typeof EDIT_MARKERS, string>> = {};
  for (const block of $getRoot().getChildren()) {
    const text = block.getTextContent();
    for (const [edit, marker] of Object.entries(EDIT_MARKERS)) {
      const id = $getNodeId(block);
      if (id && text.startsWith(marker)) targets[edit as keyof typeof EDIT_MARKERS] ??= id;
    }
  }
  return targets;
};

/**
 * Turns the placeholders into nodes and leaves three agent edits pending review (a rewrite, a
 * removal and an insertion), the way a page looks while the agent's changes wait for approval.
 * Runs once per document: it does nothing when no placeholder is left.
 */
export const prepareLongformSample = (editor: LexicalEditor) => {
  const pending = editor.getEditorState().read(() => $getRoot().getTextContent().includes('{{'));
  if (!pending) return;

  editor.update(
    () => {
      $replaceInline($getRoot());
      $replaceBlocks();
    },
    { discrete: true },
  );

  const targets = editor.getEditorState().read($editTargets);
  if (targets.rewrite)
    editor.dispatchCommand(LITEXML_APPLY_COMMAND, {
      delay: true,
      litexml: `<p id="${targets.rewrite}">AI 改写后的段落，措辞更简洁。The agent's rewrite, shorter.</p>`,
    });
  if (targets.remove)
    editor.dispatchCommand(LITEXML_REMOVE_COMMAND, { delay: true, id: targets.remove });
  if (targets.insertAfter)
    editor.dispatchCommand(LITEXML_INSERT_COMMAND, {
      afterId: targets.insertAfter,
      delay: true,
      litexml: '<p>AI 新增的一段。A paragraph the agent added.</p>',
    });
};
