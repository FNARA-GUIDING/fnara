import { safeReturnUrl } from './return-url';

describe('safeReturnUrl', () => {
  it('keeps in-app paths', () => {
    expect(safeReturnUrl('/dash/settings?x=1')).toBe('/dash/settings?x=1');
  });

  it('falls back to /dash when missing or external', () => {
    expect(safeReturnUrl(null)).toBe('/dash');
    expect(safeReturnUrl('https://evil.example')).toBe('/dash');
    expect(safeReturnUrl('//evil.example')).toBe('/dash');
  });
});
