// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { guard } from './guard.js';

it('does nothing on a server, where the SDK can be imported and called', async () => {
  const run = vi.fn();
  guard(run)();
  expect(run).not.toHaveBeenCalled();
  const sdk = await import('./index.js');
  expect(() => sdk.init({ projectKey: 'demo', pointerUrl: 'https://cdn.example.com/demo.json' })).not.toThrow();
});
