// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { describeElement, findElement } from './index.js';

function described(html: string, css = '[data-pick]') {
  document.body.innerHTML = html;
  return describeElement(document.querySelector(css)!);
}

describe('describeElement', () => {
  it('ranks stable attributes, then role and text, then structure', () => {
    const saved = described('<button data-pick data-testid="t" id="save" name="save" aria-label="Save it">Save</button>');
    expect(saved).toEqual({
      grade: 'stable',
      selectors: [
        { kind: 'testid', value: 't' },
        { kind: 'css', value: '[id="save"]' },
        { kind: 'css', value: 'button[name="save"]' },
        { kind: 'css', value: '[aria-label="Save it"]' },
        { kind: 'role', value: 'button', name: 'Save it' },
        { kind: 'text', value: 'Save' },
        { kind: 'css', value: 'html > body > button' },
      ],
    });
  });

  it.each(['mat-input-4', 'ember12', ':r1:', 'radix-«ra»', '_r_a_', '3f2b8c1e-77aa-4e0b-9d61-0c5b2f1e8a90'])(
    'ignores the generated id %s, also on an ancestor',
    (id) => {
      const saved = described(`<section id="${id}"><i id="${id}x" data-pick></i></section>`);
      expect(saved).toEqual({ grade: 'fragile', selectors: [{ kind: 'css', value: 'html > body > section > i' }] });
    },
  );

  it('ignores counters in names and numbers in labels', () => {
    expect(described('<input data-pick name="address2">').grade).toBe('stable');
    expect(described('<input data-pick name="items[0].city">').grade).toBe('fragile');
    expect(described('<input data-pick name="radio-group-5">').grade).toBe('fragile');
    expect(described('<button data-pick aria-label="Inbox, 3 new"></button>').grade).toBe('usable');
  });

  it('leaves out selectors that also match another element', () => {
    const saved = described('<div id="a"><button data-pick>Edit</button></div><p><button>Edit</button></p>');
    expect(saved).toEqual({ grade: 'fragile', selectors: [{ kind: 'css', value: '[id="a"] > button' }] });
  });

  it('never writes down what a person typed', () => {
    document.body.innerHTML = '<input><textarea>secret</textarea><div role="textbox">secret</div><h1>secret</h1>';
    document.querySelector('input')!.value = 'secret';
    // jsdom does not implement contenteditable.
    Object.defineProperty(document.querySelector('h1'), 'isContentEditable', { value: true });
    for (const el of document.body.children) {
      const saved = describeElement(el);
      expect(saved.grade).toBe('fragile');
      expect(JSON.stringify(saved)).not.toContain('secret');
    }
  });

  it('leaves typed text out of the text and labels around it', () => {
    const field = '<textarea>secret</textarea><div role="combobox">secret</div><select><option>secret</option></select>';
    const label = described(`<label data-pick>Notes ${field}<b>secret</b></label>`, 'label');
    expect(JSON.stringify(label)).toContain('secret'); // Plain text is not typed.
    document.querySelector('b')!.remove();
    expect(describeElement(document.querySelector('label')!).selectors[0]).toEqual({ kind: 'text', value: 'Notes' });
    expect(describeElement(document.querySelector('textarea')!).selectors[0]).toEqual({
      kind: 'role',
      value: 'textbox',
      name: 'Notes',
    });
    const editor = described('<section data-pick>Post<p>secret</p></section>');
    expect(JSON.stringify(editor)).toContain('secret');
    Object.defineProperty(document.querySelector('p'), 'isContentEditable', { value: true });
    expect(describeElement(document.querySelector('section')!).selectors[0]).toEqual({ kind: 'text', value: 'Post' });
  });

  it.each([
    ['a custom select', '<button role="combobox"><span data-pick>Jane Secret</span></button>'],
    ['a button that opens a listbox', '<button aria-haspopup="listbox"><span data-pick>Jane Secret</span></button>'],
    ['a chosen picture', '<div role="combobox"><img data-pick alt="Jane Secret"></div>'],
    ['a textbox', '<div role="textbox"><p><a href="/" data-pick>Jane Secret</a></p></div>'],
    ['a searchbox', '<div role="searchbox"><b data-pick>Jane Secret</b></div>'],
    ['svg text in an editor', '<div contenteditable><svg><text data-pick>Jane Secret</text></svg></div>'],
    ['MathML in an editor', '<div contenteditable="true"><math><mi data-pick>Jane Secret</mi></math></div>'],
    [
      'a mention in an editor',
      '<div contenteditable="true"><i contenteditable="false" data-pick>Jane Secret</i></div>',
    ],
    [
      'a label that points at a chosen value',
      '<i role="combobox"><b id="v">Jane Secret</b></i><button data-pick aria-labelledby="v"></button>',
    ],
  ])('never writes down what is inside a field: %s', (_, html) => {
    const saved = described(html);
    expect(saved.grade).toBe('fragile');
    expect(JSON.stringify(saved)).not.toContain('Secret');
  });

  it('never writes down a chosen value that a shadow root in the field shows', () => {
    document.body.innerHTML = '<div role="combobox"><p></p></div>';
    const shadow = document.querySelector('p')!.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<a href="/">Jane Secret</a>';
    expect(JSON.stringify(describeElement(shadow.querySelector('a')!))).not.toContain('Secret');
  });

  it('describes the options of a listbox, and does not mix them up with the chosen value', () => {
    const html = '<span>Red</span><ul role="listbox"><li role="option" data-pick>Red</li><li role="option">Blue</li></ul>';
    const saved = described(`<div role="combobox">${html}</div>`);
    expect(saved.selectors.slice(0, 2)).toEqual([
      { kind: 'role', value: 'option', name: 'Red' },
      { kind: 'text', value: 'Red' },
    ]);
  });

  it('survives form fields named like DOM properties', () => {
    const fields = ['id', 'children', 'labels', 'name'].map((name) => `<input name="${name}">`).join('');
    const saved = described(`<form data-pick id="trip">${fields}<button>Book</button></form>`);
    expect(saved.selectors[0]).toEqual({ kind: 'css', value: '[id="trip"]' });
    expect(findElement({ grade: 'usable', selectors: [{ kind: 'text', value: 'Book' }] }).element).not.toBeNull();
  });

  it('survives a form field named `matches`', () => {
    document.body.innerHTML = '<form id="cup"><select name="matches"></select><button>Go now</button></form>';
    const form = document.querySelector('form')!;
    // jsdom does not let a field replace a method, as browsers do.
    Object.defineProperty(form, 'matches', { value: document.querySelector('select') });
    expect(findElement({ grade: 'usable', selectors: [{ kind: 'text', value: 'Go' }] }).element).toBeNull();
    expect(describeElement(form).selectors[0]).toEqual({ kind: 'css', value: '[id="cup"]' });
  });

  it('quotes awkward values, and works in shadow roots and iframes', () => {
    const odd = described('<input data-pick name=\'a"b\\c\'>');
    expect(findElement(odd)).toEqual({ element: document.querySelector('input'), grade: 'stable' });

    document.body.innerHTML = '<div></div><iframe></iframe>';
    const shadow = document.querySelector('div')!.attachShadow({ mode: 'open' });
    const framed = document.querySelector('iframe')!.contentDocument!.body;
    for (const root of [shadow, framed]) {
      root.innerHTML = `<main><em>${root === framed}</em></main>`;
      const el = root.querySelector('em')!;
      expect(findElement(describeElement(el))).toEqual({ element: el, grade: 'usable' });
    }
  });
});
