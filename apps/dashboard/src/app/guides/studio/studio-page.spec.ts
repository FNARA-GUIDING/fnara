import { describe, expect, it } from 'vitest';
import { choiceOf, pageAddress } from './studio-page';

const app = 'https://app.tidemark.example';
const address = (path: string, website = app, subdomain = '') => pageAddress({ website, subdomain, path });

describe('the page to open', () => {
  it('is a path on an allowed website', () => {
    expect(address('/trips?x=1#/new')).toEqual({ url: `${app}/trips?x=1#/new` });
    expect(address('trips')).toEqual({ url: `${app}/trips` });
    expect(address('')).toEqual({ url: `${app}/` });
    expect(address(`${app}/pasted`)).toEqual({ url: `${app}/pasted` });
    expect(address('/a', 'http://localhost:4300')).toEqual({ url: 'http://localhost:4300/a' });
  });

  it.each(['https://other.example/', '//other.example/x', '\\\\other.example', 'javascript:alert(1)', 'https://me@app.tidemark.example/'])('does not lead elsewhere: %s', (path) => {
    expect(address(path)).toHaveProperty('problem');
  });

  it('fills the subdomain of a website with a star', () => {
    expect(address('/a', 'https://*.tidemark.example', 'eu.app')).toEqual({ url: 'https://eu.app.tidemark.example/a' });
    for (const wrong of ['', 'a/b', 'evil.example/', 'a b']) expect(address('/', 'https://*.tidemark.example', wrong)).toHaveProperty('problem');
  });

  it('needs https away from this computer', () => {
    expect(address('/', 'http://app.tidemark.example')).toHaveProperty('problem');
  });

  it('reads the page of last time back into the fields', () => {
    expect(choiceOf(`${app}/trips?x=1`, [app])).toEqual({ website: app, subdomain: '', path: '/trips?x=1' });
    expect(choiceOf('https://eu.tidemark.example:8443/a', ['https://*.tidemark.example:8443'])).toEqual({ website: 'https://*.tidemark.example:8443', subdomain: 'eu', path: '/a' });
    expect(choiceOf('https://gone.example/', [app])).toBeUndefined();
    expect(choiceOf('', [app])).toBeUndefined();
  });
});
