import { open, seal } from './secret-box.js';

const key = Buffer.alloc(32, 1);

describe('a sealed secret', () => {
  it('opens with the same key and owner, and never looks the same twice', () => {
    const sealed = seal('sk_secret', key, 'project');
    expect(sealed).not.toContain('sk_secret');
    expect(open(sealed, key, 'project')).toBe('sk_secret');
    expect(seal('sk_secret', key, 'project')).not.toBe(sealed);
  });

  it('does not open with another key or owner, or after a change', () => {
    const sealed = seal('sk_secret', key, 'project');
    const changed = sealed.slice(0, -4) + (sealed.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    expect(() => open(sealed, Buffer.alloc(32, 2), 'project')).toThrow();
    expect(() => open(sealed, key, 'other')).toThrow();
    expect(() => open(changed, key, 'project')).toThrow();
    expect(() => open('sk_secret', key, 'project')).toThrow('Not a sealed secret');
  });
});
