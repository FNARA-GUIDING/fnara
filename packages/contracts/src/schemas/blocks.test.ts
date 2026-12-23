import { describe, expect, it } from 'vitest';
import { blocksSchema, httpUrlSchema, linkUrlSchema, tourBlocksSchema, youtubeUrlSchema } from './index.js';

const ID = 'M7lc1UVf-VE';

describe('youtube addresses', () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?list=PL1&v=${ID}&t=10s`,
    `https://m.youtube.com/watch?v=${ID}#t=1`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/embed/${ID}/`,
    `https://www.youtube-nocookie.com/embed/${ID}?rel=0`,
  ])('accepts %s', (url) => expect(youtubeUrlSchema.safeParse(url).success).toBe(true));

  it.each([
    `http://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com.evil.example/watch?v=${ID}`,
    `https://evilyoutube.com/watch?v=${ID}`,
    `https://www.youtube.com@evil.example/watch?v=${ID}`,
    `https://evil.example/https://youtu.be/${ID}`,
    `https://evil.example/?u=https://www.youtube.com/watch?v=${ID}`,
    `javascript:alert(1)//https://youtu.be/${ID}`,
    `https://youtu.be/${ID}\njavascript:alert(1)`,
    'https://www.youtube.com/watch?v=short',
    `https://www.youtube.com/watch?v=${ID}x`,
    `https://www.youtube.com/watch?x=1#&v=${ID}`,
    'https://www.youtube.com/embed/videoseries?list=PL1',
    'https://www.youtube.com/@channel',
    'https://vimeo.com/123456789',
  ])('refuses %j', (url) => expect(youtubeUrlSchema.safeParse(url).success).toBe(false));
});

describe('addresses', () => {
  it.each(['https://example.com/a?b=c', 'http://localhost:4200', '/billing?tab=1', '/', 'mailto:help@example.com',
    'mailto:a@example.com,b@example.com?cc=c@example.com&subject=Hi', 'tel:+1-555-0100', 'https://example.com/@team?to=a@b.c'])(
    'link accepts %s',
    (url) => expect(linkUrlSchema.safeParse(url).success).toBe(true),
  );

  it.each(['javascript:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', '//evil.example', '/\\evil.example', 'billing', '',
    'https://google.com@evil.example/', 'https://user:pass@evil.example', 'mailto:help', 'tel:', 'tel:call-me'])(
    'link refuses %j',
    (url) => expect(linkUrlSchema.safeParse(url).success).toBe(false),
  );

  it('a picture needs http(s)', () => {
    expect(httpUrlSchema.safeParse('https://cdn.example.com/a.png').success).toBe(true);
    for (const url of ['/a.png', 'https://cdn.example.com@evil.example/a.png', 'tel:123', 'mailto:a@example.com', 'data:image/png;base64,AA']) {
      expect(httpUrlSchema.safeParse(url).success).toBe(false);
    }
  });
});

describe('blocks', () => {
  const next = { type: 'button', id: 'b', label: 'Next', style: 'primary', action: { type: 'next' } };

  it('allows "next" only in tours', () => {
    expect(tourBlocksSchema.safeParse([next]).success).toBe(true);
    expect(blocksSchema.safeParse([next]).success).toBe(false);
  });

  it('refuses an empty list, blank text and a repeated id', () => {
    const text = { type: 'text', id: 'a', text: 'Hi' };
    expect(blocksSchema.safeParse([text]).success).toBe(true);
    expect(blocksSchema.safeParse([]).success).toBe(false);
    expect(blocksSchema.safeParse([{ ...text, text: '  ' }]).success).toBe(false);
    expect(blocksSchema.safeParse([text, text]).success).toBe(false);
  });
});
