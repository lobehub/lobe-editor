import type {
  CodemirrorEditLock,
  CodemirrorEditLockOwner,
  CodemirrorEditLockProvider,
} from '@/plugins/codemirror-block/service';

import type { LoroUserState } from '../plugin/awareness';
import type { LoroPluginState } from '../service';

interface AwarenessDataWithLock {
  editingBlock?: CodemirrorEditLock | null;
}

const awarenessDataOf = (state: LoroUserState | null | undefined): AwarenessDataWithLock => {
  const data = state?.awarenessData;
  return data && typeof data === 'object' ? (data as AwarenessDataWithLock) : {};
};

const editingBlockOf = (state: LoroUserState | null | undefined): CodemirrorEditLock | null => {
  const block = awarenessDataOf(state).editingBlock;
  return block && typeof block.key === 'string' ? block : null;
};

/**
 * The CodeMirror edit lock over Loro presence. A lock names the block by its TreeID,
 * which every peer shares, rather than the local Lexical key the code block passes in.
 */
export function createLoroCodemirrorEditLockProvider(
  state: LoroPluginState,
): CodemirrorEditLockProvider {
  const { awareness } = state;
  const sharedKey = (key: string) => state.binding?.idOf(key) ?? key;

  const updateLocalLock = (key: string, nextLock: CodemirrorEditLock | null) => {
    const local = awareness.getLocalState();
    if (!local) return;
    const awarenessData = { ...awarenessDataOf(local) };
    if (nextLock) awarenessData.editingBlock = nextLock;
    else if (awarenessData.editingBlock?.key === key) delete awarenessData.editingBlock;
    awareness.setLocalState({ ...local, awarenessData: awarenessData as Record<string, unknown> });
  };

  const getRemoteLockOwner = (key: string): CodemirrorEditLockOwner | null => {
    const target = sharedKey(key);
    for (const [clientId, userState] of awareness.getStates()) {
      if (clientId === awareness.clientId) continue;
      const lock = editingBlockOf(userState);
      if (lock?.key === target) return { id: clientId, lock, name: userState.name };
    }
    return null;
  };

  return {
    acquireLock: (key, label) => {
      if (getRemoteLockOwner(key)) return false;
      updateLocalLock(sharedKey(key), { key: sharedKey(key), label, updatedAt: Date.now() });
      return true;
    },
    getRemoteLockOwner,
    releaseLock: (key) => updateLocalLock(sharedKey(key), null),
    subscribe: (listener) => {
      awareness.on('update', listener);
      return () => awareness.off('update', listener);
    },
  };
}
