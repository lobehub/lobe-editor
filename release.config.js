import { semanticRelease } from '@lobehub/lint';
import gitmojiPreset from 'conventional-changelog-gitmoji-config';

// semantic-release 25 的 commit-analyzer / release-notes-generator 走 conventional-changelog v8 的加载器，
// 会把 `config` 指向的 preset 当函数调用；`conventional-changelog-gitmoji-config` 仍是老格式（默认导出对象），
// 于是抛 `TypeError: ((intermediate value) || (intermediate value)) is not a function`。
// 这里把 preset 的 parserOpts / writerOpts 内联进插件参数、去掉 config 字段，其余沿用 @lobehub/lint 的共享配置。
//
// 另外：conventional-changelog 会把 commit 对象冻结，而 gitmoji 的 writerOpts.transform 就地改写它们，
// 直接透传会抛 `Cannot modify immutable object`，所以先复制 commit / notes / references 再交给 transform。
const PLUGINS_WITH_PRESET = new Set([
  '@semantic-release/commit-analyzer',
  '@semantic-release/release-notes-generator',
]);

const writerOpts = {
  ...gitmojiPreset.writerOpts,
  transform: (commit, context) =>
    gitmojiPreset.writerOpts.transform(
      {
        ...commit,
        notes: (commit.notes ?? []).map((note) => ({ ...note })),
        references: (commit.references ?? []).map((reference) => ({ ...reference })),
      },
      context,
    ),
};

const plugins = (semanticRelease.plugins ?? []).map((plugin) => {
  if (!Array.isArray(plugin)) return plugin;

  const [name, options = {}] = plugin;
  if (!PLUGINS_WITH_PRESET.has(name)) return plugin;

  const withoutPreset = Object.fromEntries(
    Object.entries(options).filter(([key]) => key !== 'config'),
  );

  const presetOptions =
    name === '@semantic-release/release-notes-generator'
      ? { parserOpts: { ...gitmojiPreset.parserOpts }, writerOpts }
      : { parserOpts: { ...gitmojiPreset.parserOpts } };

  return [name, { ...withoutPreset, ...presetOptions }];
});

export default { ...semanticRelease, plugins };
