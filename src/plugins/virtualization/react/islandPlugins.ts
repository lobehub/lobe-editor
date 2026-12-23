import type { IEditor, IEditorKernel, IPlugin } from '@/types';

const constructorOf = (plugin: IPlugin) => (Array.isArray(plugin) ? plugin[0] : plugin);

/**
 * The plugins an island gets: the document editor's, minus those that own state outside the
 * editor (`virtualIsland: 'exclude' | 'unsupported'`). A copy of a collaboration or persistence
 * plugin in every island would bind each island, holding one block, to the shared document.
 */
export function islandPlugins(plugins: IPlugin[]): IPlugin[] {
  return plugins.filter((plugin) => !constructorOf(plugin).virtualIsland);
}

/** Plugins on the document editor that the virtualized surface cannot run with (YjsPlugin until P3). */
export function unsupportedPlugins(editor: IEditor): string[] {
  const plugins = (editor as IEditorKernel).getPlugins?.() ?? [];
  return plugins
    .map(constructorOf)
    .filter((plugin) => plugin.virtualIsland === 'unsupported')
    .map((plugin) => plugin.pluginName);
}
