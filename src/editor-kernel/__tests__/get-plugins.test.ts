import { describe, expect, it } from 'vitest';

import { KernelPlugin } from '../plugin';
import { Kernel } from '../kernel';

const First = class extends KernelPlugin {
  static pluginName = 'GetPluginsFirst';
};
const Second = class extends KernelPlugin {
  static pluginName = 'GetPluginsSecond';
};

describe('Kernel.getPlugins', () => {
  it('lists the registered plugins with their latest configs, in registration order', () => {
    const kernel = new Kernel();
    kernel.registerPlugin(First as never, { a: 1 });
    kernel.registerPlugin(Second as never);
    kernel.registerPlugin(First as never, { a: 2 });
    expect(kernel.getPlugins()).toEqual([
      [First, { a: 2 }],
      [Second, {}],
    ]);
  });

  it('builds a kernel with the same plugins', () => {
    const kernel = new Kernel();
    kernel.registerPlugin(First as never, { a: 1 });
    const copy = new Kernel();
    copy.registerPlugins(kernel.getPlugins());
    expect(copy.getPlugins()).toEqual(kernel.getPlugins());
  });
});
