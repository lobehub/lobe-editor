import {
  $getEditor,
  $getNodeByKey,
  $getRoot,
  $isElementNode,
  type EditorState,
  type LexicalEditor,
  type LexicalNode,
  RootNode,
} from 'lexical';

/** Lexical's dirty type of an update that replaced the state (setEditorState). */
const FULL_RECONCILE = 2;

interface BlockText {
  /** An element that is not inline: Lexical puts a blank line after it unless it is last. */
  separated: boolean;
  text: string;
}

/** Length of a block's text with the blank line after it (`last`: none). */
const blockLength = (block: BlockText, last: boolean) =>
  block.text.length + (block.separated && !last ? 2 : 0);

function join(order: string[], blocks: Map<string, BlockText>) {
  let text = '';
  const last = order.length - 1;
  order.forEach((key, index) => {
    const block = blocks.get(key)!;
    text += block.text;
    if (block.separated && index !== last) text += '\n\n';
  });
  return text;
}

const blockText = (node: LexicalNode): BlockText => ({
  separated: $isElementNode(node) && !node.isInline(),
  text: node.getTextContent(),
});

/**
 * Caches the document text on the root of a document editor that has no DOM, while something
 * listens to its text (`registerTextContentListener`, e.g. a placeholder). Lexical's reconciler
 * caches it on a DOM editor; without one, every commit computes the text of the whole document
 * twice (before and after). Here the text of a top-level block is computed again only when the
 * update wrote a node inside it, and the cache only lives through the commit it was computed for:
 * it is cleared once the update listeners run, so an update the transform does not see (one that
 * skips transforms, such as a collaboration pull) never reads a stale text.
 */
export function registerRootTextCache(editor: LexicalEditor): () => void {
  /** Top-level keys in order, with their texts, as of `base`. */
  let order: string[] = [];
  let blocks = new Map<string, BlockText>();
  let base: EditorState | null = null;
  /** The text as of `base`. */
  let whole = '';
  const texts = new WeakMap<EditorState, string>();
  const cached = new Set<RootNode>();

  /** The update kept the top-level list of `previous` (no block moved, arrived or left). */
  const $sameTopLevel = (previous: EditorState, written: Iterable<string>) => {
    const root = $getRoot();
    const before = previous._nodeMap.get('root') as RootNode | undefined;
    if (
      !before ||
      root.__size !== before.__size ||
      root.__first !== before.__first ||
      root.__last !== before.__last ||
      root.__size !== order.length
    )
      return false;
    for (const key of written) {
      if (key === 'root') continue;
      const node = $getNodeByKey(key);
      const old = previous._nodeMap.get(key);
      if (node?.__parent !== 'root' && old?.__parent !== 'root') continue;
      if (
        !node ||
        !old ||
        node.__parent !== old.__parent ||
        node.__prev !== old.__prev ||
        node.__next !== old.__next
      )
        return false;
    }
    return true;
  };

  const stopTransform = editor.registerNodeTransform(RootNode, (root) => {
    const active = $getEditor();
    const pending = active._pendingEditorState;
    if (!pending || active._listeners.textcontent.size === 0) {
      base = null;
      return;
    }
    const previous = active._editorState;
    const written = active._cloneNotNeeded.keys();
    if (
      active._dirtyType !== FULL_RECONCILE &&
      (base === previous || base === pending) &&
      $sameTopLevel(previous, active._cloneNotNeeded.keys())
    ) {
      const stale = new Set<string>();
      for (const key of written) {
        const node = key === 'root' ? null : $getNodeByKey(key);
        if (!node || !node.isAttached()) continue;
        const top = node.getTopLevelElement();
        if (top) stale.add(top.getKey());
      }
      if (stale.size === 1) {
        // One block changed (typing): splice its text into the document's.
        const [key] = stale;
        const next = blockText($getNodeByKey(key)!);
        const old = blocks.get(key)!;
        if (next.separated === old.separated) {
          let start = 0;
          for (const other of order) {
            if (other === key) break;
            start += blockLength(blocks.get(other)!, false);
          }
          whole = whole.slice(0, start) + next.text + whole.slice(start + old.text.length);
          blocks.set(key, next);
          stale.clear();
        }
      }
      if (stale.size) {
        for (const key of stale) blocks.set(key, blockText($getNodeByKey(key)!));
        whole = join(order, blocks);
      }
    } else {
      const children = root.getChildren();
      order = children.map((child) => child.getKey());
      blocks = new Map(children.map((child) => [child.getKey(), blockText(child)]));
      whole = join(order, blocks);
    }
    base = pending;
    const text = whole;
    texts.set(pending, text);
    // Before the commit compares it with the text of the state it replaces.
    const before = texts.get(previous);
    const previousRoot = previous._nodeMap.get('root') as RootNode | undefined;
    if (before !== undefined && previousRoot && previousRoot !== root.getLatest()) {
      previousRoot.__cachedText = before;
      cached.add(previousRoot);
    }
    if (root.getLatest().__cachedText !== text) root.getWritable().__cachedText = text;
    cached.add(root.getLatest());
  });
  const stopListener = editor.registerUpdateListener(() => {
    for (const root of cached) root.__cachedText = null;
    cached.clear();
  });
  return () => {
    stopTransform();
    stopListener();
    for (const root of cached) root.__cachedText = null;
    cached.clear();
  };
}
