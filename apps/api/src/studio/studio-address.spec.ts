import { covers } from '../websites/origins.js';
import { isSafePage, studioAddress } from './studio-address.js';

const opened = (page: string) => studioAddress(new URL(page), 'T');

describe('the address to open', () => {
  it('carries the token in the fragment only', () => {
    expect(opened('https://app.example.com/a?b=1')).toBe('https://app.example.com/a?b=1#fnara-studio=T');
    expect(opened('https://app.example.com/a#')).toBe('https://app.example.com/a#fnara-studio=T');
  });

  it('keeps a fragment that was there, and drops an earlier token', () => {
    expect(opened('https://app.example.com/#/settings?tab=2')).toBe('https://app.example.com/#/settings?tab=2&fnara-studio=T');
    expect(opened('https://app.example.com/#fnara-studio=old')).toBe('https://app.example.com/#fnara-studio=T');
    expect(opened('https://app.example.com/#top&fnara-studio=old')).toBe('https://app.example.com/#top&fnara-studio=T');
  });

  it('keeps the fragment of the site exactly', () => {
    expect(opened('https://app.example.com/#/r?x=1&&y=2')).toBe('https://app.example.com/#/r?x=1&&y=2&fnara-studio=T');
    expect(opened('https://app.example.com/#a&')).toBe('https://app.example.com/#a&&fnara-studio=T');
    expect(opened('https://app.example.com/##a')).toBe('https://app.example.com/##a&fnara-studio=T');
    expect(opened('https://app.example.com/#a&fnara-studio=old&&b')).toBe('https://app.example.com/#a&&b&fnara-studio=T');
  });

  it('drops a text fragment, which would hide the token from scripts', () => {
    expect(opened('https://app.example.com/#:~:text=Save')).toBe('https://app.example.com/#fnara-studio=T');
    expect(opened('https://app.example.com/#top:~:text=Save&text=more')).toBe('https://app.example.com/#top&fnara-studio=T');
  });

  it('is https, or http on this computer', () => {
    for (const page of ['https://app.example.com', 'http://localhost:4200', 'http://127.0.0.1/a', 'http://[::1]:80']) expect(isSafePage(new URL(page)), page).toBe(true);
    for (const page of ['http://app.example.com', 'http://localhost.example.com', 'http://localhost.', 'ws://localhost', 'javascript:alert(1)', 'data:,x', 'blob:https://app.example.com/1']) {
      expect(isSafePage(new URL(page)), page).toBe(false);
    }
  });

  it('is on another website with another port or a trailing dot', () => {
    for (const allowed of ['https://app.example.com', 'https://*.example.com']) {
      expect(covers(allowed, new URL('https://app.example.com:443/x').origin)).toBe(true);
      expect(covers(allowed, new URL('https://app.example.com:444').origin)).toBe(false);
      expect(covers(allowed, new URL('https://app.example.com.').origin)).toBe(false);
      expect(covers(allowed, new URL('https://app.example.com.evil.example').origin)).toBe(false);
    }
  });
});
