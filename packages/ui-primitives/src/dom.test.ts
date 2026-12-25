// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { read } from './dom.js';

describe('read', () => {
  it('answers as the DOM does, past a property put on the node itself', () => {
    document.body.innerHTML = '<div><p></p></div><form><input></form><svg></svg>';
    for (const element of document.querySelectorAll('div,form')) {
      const { children, localName, parentElement } = element;
      for (const key of ['children', 'localName', 'parentElement']) Object.defineProperty(element, key, { value: 'of the site' });
      expect(read(element, 'children')).toBe(children);
      expect(read(element, 'localName')).toBe(localName);
      expect(read(element, 'parentElement')).toBe(parentElement);
    }
    // Not a property of this kind of node in the DOM: what is on it, and no error.
    const drawing = document.querySelector('svg')!;
    Object.defineProperty(drawing, 'isContentEditable', { value: true });
    expect(read(drawing as unknown as HTMLElement, 'isContentEditable')).toBe(true);
  });

  it('answers past an own property where a class of the site has a method of that name', () => {
    class Site extends HTMLElement {
    }
    Object.defineProperty(Site.prototype, 'children', { value: () => {}, configurable: true });
    customElements.define('site-element', Site);
    const element = document.createElement('site-element');
    Object.defineProperty(element, 'children', { value: 'of the site' });
    expect(read(element, 'children')).toHaveProperty('length', 0);
  });
});
