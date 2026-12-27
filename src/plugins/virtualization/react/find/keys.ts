export type FindKeyAction = 'close' | 'next' | 'prev';

/** What a key pressed in the find input does: browser find-bar conventions. */
export function resolveFindKey(key: string, shiftKey: boolean): FindKeyAction | undefined {
  if (key === 'Enter') return shiftKey ? 'prev' : 'next';
  if (key === 'ArrowDown') return 'next';
  if (key === 'ArrowUp') return 'prev';
  if (key === 'Escape') return 'close';
  return undefined;
}

const isApple = () =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || '');

/** Cmd+F on Apple platforms, Ctrl+F elsewhere (Ctrl+F moves the caret on a Mac). */
export function isFindShortcut(event: KeyboardEvent): boolean {
  if (event.altKey || event.shiftKey || event.key.toLowerCase() !== 'f') return false;
  return isApple() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

/**
 * Whether a Mod+F pressed on `target` is this document's to answer: pressed inside the document's
 * container or its own find bar, or with nothing on the page focused. A field elsewhere on the page
 * (a chat input, a sidebar search) keeps the shortcut for the host.
 */
export function ownsFindShortcut(
  target: EventTarget | null,
  container: HTMLElement | null,
  bar: HTMLElement | null,
): boolean {
  if (!(target instanceof Node)) return true;
  if (target === document.body || target === document.documentElement) return true;
  if (bar?.contains(target)) return true;
  return !!container?.contains(target);
}
