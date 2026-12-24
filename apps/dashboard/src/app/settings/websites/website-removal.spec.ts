import { whatStops } from './website-removal';

describe('what stops when a website is removed', () => {
  it('says that results stop, and that guides stay until the snippet is gone', () => {
    const text = whatStops('https://app.example.com', ['https://app.example.com', 'https://example.com']);
    expect(text).toContain('app.example.com: within a minute we stop counting');
    expect(text).toContain('Guides keep showing there until you take the snippet off the site.');
  });

  it('says that nothing changes when a wildcard still allows it', () => {
    expect(whatStops('https://app.example.com', ['https://app.example.com', 'https://*.example.com'])).toBe(
      'Nothing changes for app.example.com: *.example.com allows it too.',
    );
  });

  it('does not claim that a wildcard stops websites that have their own entry', () => {
    expect(whatStops('https://*.example.com', ['https://app.example.com', 'https://*.example.com'])).toContain('Websites that only this entry allows');
  });
});
