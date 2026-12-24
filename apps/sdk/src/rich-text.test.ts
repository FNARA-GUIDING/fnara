import { describe, expect, it } from 'vitest';
import { renderHtml } from './rich-text.js';

const html = (text: string) => renderHtml(text, 'new tab').innerHTML;

describe('renderHtml', () => {
  it('builds what an article can hold', () => {
    const all =
      '<h2>A</h2><h3>B</h3><h4>C</h4><p>One<br>two <strong>b</strong> <em>i</em> <u>u</u> <s>s</s> <code>c</code></p><hr><ul><li>x<ol><li>y</li></ol></li></ul><blockquote><p>q</p></blockquote><pre><code>a\n  b</code></pre>';
    expect(html(all)).toBe(all);
    expect(html('<p>a<br />b</p>')).toBe('<p>a<br>b</p>');
  });

  it('reads the signs that are written as a code, once', () => {
    expect(renderHtml('<p>1 &lt; 2 &amp;amp; &quot;x&quot;</p>', '').textContent).toBe('1 < 2 &amp; "x"');
  });

  it('opens other sites in a new tab, and this one here', () => {
    expect(html('<a href="https://a.example/?a=1&amp;b=2">x</a>')).toBe(
      '<a href="https://a.example/?a=1&amp;b=2" target="_blank" rel="noopener">x<span class="status"> (new tab)</span></a>',
    );
    expect(html('<a href="/team">x</a>')).toBe('<a href="/team">x</a>');
    expect(html('<a href="mailto:a@b.example">x</a>')).toBe('<a href="mailto:a@b.example">x</a>');
  });

  it('shows pictures and callouts', () => {
    expect(html('<img src="https://a.example/a.png" alt="A &gt; B" />')).toMatch(/^<img alt="A (>|&gt;) B" src="https:\/\/a.example\/a.png">$/);
    expect(html('<aside data-tone="tip"><p>x</p></aside>')).toBe('<aside class="callout tip" role="note"><p>x</p></aside>');
    expect(html('<aside data-tone="x y">x</aside>')).toBe('<aside class="callout info" role="note">x</aside>');
  });

  // The API takes these out. This is for a file that did not come from there.
  it('makes nothing that is not on the list', () => {
    expect(html('<script>alert(1)</script><iframe src="https://a.example"></iframe><p onclick="alert(1)" style="x">a</p>')).toBe('alert(1)<p>a</p>');
    expect(html('<a href="javascript:alert(1)">x</a><img src="javascript:x" onerror="alert(1)">')).toBe('<a>x</a><img alt="">');
    expect(html('<svg><p>a</svg></b>')).toBe('<p>a</p>');
  });

  it('survives markup that is broken', () => {
    expect(html('</p>a<p>b<strong>c</p>d < e')).toBe('a<p>b<strong>c</strong></p>d &lt; e');
    expect(html('')).toBe('');
    const before = performance.now();
    html(`<a ${'x '.repeat(20_000)}`);
    html('<p '.repeat(20_000));
    expect(performance.now() - before).toBeLessThan(2000);
  });
});
