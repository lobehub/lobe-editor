import { describe, expect, it } from 'vitest';

import { LoroAwareness, type LoroUserState } from '../plugin/awareness';

const user = (name: string): LoroUserState => ({
  anchorPos: null,
  awarenessData: {},
  color: '#000',
  focusPos: null,
  focusing: true,
  name,
});

const pair = () => {
  const a = new LoroAwareness('1');
  const b = new LoroAwareness('2');
  a.subscribeLocalUpdates((update) => b.apply(update));
  return { a, b };
};

const later = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('LoroAwareness', () => {
  it('delivers the last of several states set within one millisecond', async () => {
    const { a, b } = pair();
    for (let index = 0; index < 50; index++) a.setLocalState(user(`state ${index}`));
    expect(a.getLocalState()?.name).toBe('state 49');
    await later();
    expect(b.getStates().get('1')?.name).toBe('state 49');
  });

  it('delivers a removal made right after a state', async () => {
    const { a, b } = pair();
    a.setLocalState(user('here'));
    a.setLocalState(null);
    expect(a.getLocalState()).toBeNull();
    await later();
    expect(b.getStates().has('1')).toBe(false);
  });

  it('sends a pending state at once when destroyed', () => {
    // Repeated so some runs straddle a millisecond boundary.
    for (let run = 0; run < 200; run++) {
      const { a, b } = pair();
      a.setLocalState(user('first'));
      a.setLocalState(user('last'));
      a.flush();
      expect(b.getStates().get('1')?.name).toBe('last');
    }
  });
});
