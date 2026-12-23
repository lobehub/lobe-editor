export { type DocumentRow, VirtualDocument } from './core/document';
export { estimateHeight, HeightIndex, TypePool } from './core/layout';
export { PreserveNodeManager } from './core/preserve';
export { EditorRecycler, VIRTUAL_BIND_TAG } from './core/recycler';
export * from './find';
export { createRecyclerBlockLocator, type RecyclerBlockLocator } from './locator/recycler-locator';
export {
  type BlockLocator,
  getBlockLocator,
  registerBlockLocator,
  watchBlockLocator,
} from './locator/registry';
export { createStandardBlockLocator } from './locator/standard-locator';
export * from './react';
export type { EditorVirtualizationOptions } from './types';
export { $serializeBlock, $serializeBlocks, type SerializedBlock } from './utils/serialize';
export { shouldVirtualize, VIRTUAL_MIN_BLOCKS, VIRTUAL_MIN_NODES } from './utils/threshold';
