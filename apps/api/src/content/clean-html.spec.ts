import { cleanHtml, textOf } from './clean-html.js';

it('keeps what an article is made of', () => {
  for (const html of [
    '<h2>Title</h2><h3>Part</h3><p>One <strong>bold</strong> <em>word</em>, <u>and</u> <s>more</s>.<br />Next</p><hr />',
    '<ol><li>First<ul><li>Inside</li></ul></li></ol><blockquote>Said</blockquote><pre><code>a &lt; b</code></pre>',
    '<a href="https://example.com/a?b=1&amp;c=2">Site</a><a href="mailto:help@example.com">Mail</a><a href="/billing">Here</a>',
    '<aside data-tone="warning"><p>Careful</p></aside><p><img src="https://example.com/a.png" alt="A &quot;picture&quot;" /></p>',
  ]) expect(cleanHtml(html)).toBe(html);
});

it('turns what Word and older editors write into it', () => {
  expect(cleanHtml('<h1 class="MsoTitle">A</h1><p style="color:red"><b>b</b><i>i</i><del>d</del><font face="x">f</font></p>')).toBe('<h2>A</h2><p><strong>b</strong><em>i</em><s>d</s>f</p>');
  expect(cleanHtml('<aside data-tone="evil" id="x">a</aside>')).toBe('<aside data-tone="info">a</aside>');
});

it.each([
  ['a script', '<p>a</p><script>alert(1)</script>', '<p>a</p>'],
  ['a script in capitals that never ends', 'a<SCRIPT SRC=//evil.example/x.js>', 'a'],
  ['a script inside another', '<scr<script>ipt>alert(1)</script>', 'ipt&gt;alert(1)'],
  ['a handler', '<p onclick="alert(1)">a</p>', '<p>a</p>'],
  ['a picture that fails', '<img src=x onerror=alert(1)>', ''],
  ['a picture with a tag in its text', `<img src="https://example.com/a" alt='"><script>alert(1)</script>'>`, '<img src="https://example.com/a" alt="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;" />'],
  ['a picture inside the page itself', '<img src="data:image/svg+xml,<svg onload=alert(1)>">', ''],
  ['a link that runs code', '<a href="javascript:alert(1)">a</a>', '<a>a</a>'],
  ['one that hides it', '<a href=" java&#10;script:alert(1)">a</a>', '<a>a</a>'],
  ['a link that hides its site', '<a href="https://good.example@evil.example">a</a><a href="//evil.example">b</a>', '<a>a</a><a>b</a>'],
  ['a drawing', '<svg><p><style><img src=x onerror=alert(1)></style></p></svg><math><mtext>x</mtext></math>', ''],
  ['an embedded page, also from YouTube', '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe><iframe srcdoc="<script>alert(1)</script>"></iframe>a', 'a'],
  ['a form, styles and a new address for all links', '<form action="https://evil.example"><input></form><style>p{}</style><link rel="stylesheet"><base href="https://evil.example">a', 'a'],
])('takes out %s', (_, html, clean) => {
  expect(cleanHtml(html)).toBe(clean);
  // Nothing comes back to life the second time.
  expect(cleanHtml(clean)).toBe(clean);
});

it('is quick with a text that was made to be slow', () => {
  const start = performance.now();
  for (const part of ['<ul><li>', '<p>', '<', '<a href="', '<img src="https://a.example/b">']) cleanHtml(part.repeat(100_000 / part.length));
  expect(performance.now() - start).toBeLessThan(3_000);
});

it('gives the words to read', () => {
  expect(textOf('<h2>Set up</h2><p>Cl<strong>ick</strong> <a href="/a">here</a> &amp; wait &lt;p&gt;</p>').split(/\s+/).filter(Boolean)).toEqual(['Set', 'up', 'Click', 'here', '&', 'wait', '<p>']);
});
