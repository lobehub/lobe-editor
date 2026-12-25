import { $createFileNode } from '@/plugins/file/node/FileNode';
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
 * Mentions and files have no Markdown reader, so the text carries
 * `{{mention:Name}}` and `{{file:name|size}}` placeholders that
 * `replaceInlinePlaceholders` turns into nodes after the Markdown loads.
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
3. 第三项 Ordered three

从 9 开始编号的有序列表 A list that starts at nine：

9. 第九项 Ninth item
10. 两位数序号 two digits
11. 第十一项 eleven

- [ ] 待办事项 Todo item
- [x] 已完成事项 Done item
- [ ] 带 \`code\` 和 **粗体** 的待办

## 引用与提示 Quotes and alerts

> 引用块 Blockquote：设计的价值在于“确定性”。This is a quoted English sentence that should wrap naturally inside the quote bar.
>
> 第二段引用 Second paragraph of the quote.

> [!NOTE]
> 提示 Note：中文和 English 混排的提示。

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
\`\`\`

## 表格 Tables

| 套餐 Plan | 每页上限 Limit | 价格 Price | 说明 Notes |
| :--- | ---: | ---: | :--- |
| 免费版 Free | 512 KiB | 0.00 | 超过 110% 后不能再变大 |
| Pro | 8 MiB | 120.00 | 适合长文档 long documents，以及一段很长的说明，用来观察单元格里的换行 |
| Max | 10 MiB | 3,480.00 | — |

## 公式 Math

$$
\\int_{0}^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}
$$

## 图表 Chart

\`\`\`chart
{ "version": 1, "type": "bar", "x": "plan", "series": ["limit"], "data": [{ "plan": "Free", "limit": 0.5 }, { "plan": "Pro", "limit": 8 }, { "plan": "Max", "limit": 10 }] }
\`\`\`

## 图片与视频 Image and video

![葡萄柚切片 Grapefruit](https://interactive-examples.mdn.mozilla.net/media/cc0-images/grapefruit-slice-332-332.jpg "图片说明 Image caption")

<video src="https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4" title="视频说明 Video caption" style="width: 75%" controls></video>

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

const PLACEHOLDER = /\{\{(mention|file):([^}]+)\}\}/;

const $replaceIn = (node: LexicalNode) => {
  if ($isElementNode(node)) {
    for (const child of node.getChildren()) $replaceIn(child);
    return;
  }
  if (!$isTextNode(node)) return;

  let text = node;
  let match = PLACEHOLDER.exec(text.getTextContent());
  while (match) {
    const [whole, kind, value] = match;
    const parts = text.splitText(match.index, match.index + whole.length);
    const target = match.index === 0 ? parts[0] : parts[1];
    const rest = match.index === 0 ? parts[1] : parts[2];
    if (kind === 'mention') {
      target.replace($createMentionNode(value));
    } else {
      const [name, size] = value.split('|');
      target.replace($createFileNode(name, SAMPLE_FILE_URL, Number(size), 'uploaded'));
    }
    if (!rest) break;
    text = rest;
    match = PLACEHOLDER.exec(text.getTextContent());
  }
};

/** Turns the `{{mention:…}}` and `{{file:…}}` placeholders into nodes. */
export const replaceInlinePlaceholders = (editor: LexicalEditor) =>
  editor.update(() => $replaceIn($getRoot()), { discrete: true });
