import { CommonPlugin } from '@/plugins/common/plugin';
import type { IEditor, IEditorKernel, IPlugin } from '@/types';

const constructorOf = (plugin: IPlugin) => (Array.isArray(plugin) ? plugin[0] : plugin);

/**
 * The plugins an island gets: the document editor's, minus those that own state outside the
 * editor (`virtualIsland: 'exclude' | 'unsupported'`). A copy of a collaboration or persistence
 * plugin in every island would bind each island, holding one block, to the shared document.
 */
export function islandPlugins(plugins: IPlugin[]): IPlugin[] {
  return plugins
    .filter((plugin) => !constructorOf(plugin).virtualIsland)
    .map((plugin) =>
      // Heading anchors come from the document editor (see headingAnchors.ts): an island holding
      // one block would deduplicate slugs against that block only.
      constructorOf(plugin) === CommonPlugin
        ? [
            CommonPlugin,
            {
              ...(Array.isArray(plugin) ? plugin[1] : {}),
              enableHeadingAnchor: false,
              // Ids, the trailing paragraph and undo history are the document editor's.
              fragment: true,
            },
          ]
        : plugin,
    );
}

/** Plugins on the document editor that the virtualized surface cannot run with (YjsPlugin until P3). */
export function unsupportedPlugins(editor: IEditor): string[] {
  const plugins = (editor as IEditorKernel).getPlugins?.() ?? [];
  return plugins
    .map(constructorOf)
    .filter((plugin) => plugin.virtualIsland === 'unsupported')
    .map((plugin) => plugin.pluginName);
}
