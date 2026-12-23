import { describe, expect, it } from 'vitest';

import { Kernel } from '../kernel';

describe('Kernel.registerLocale', () => {
  it('changes only its own kernel, not the default strings other kernels read', () => {
    const first = new Kernel();
    const second = new Kernel();
    first.registerLocale({ cancel: 'Abbrechen' });
    expect(first.t('cancel')).toBe('Abbrechen');
    expect(second.t('cancel')).toBe('Cancel');
    expect(new Kernel().t('cancel')).toBe('Cancel');
  });
});
