import type { Release } from '@fnara/contracts';
import fixture from '@fnara/contracts/fixtures/release.json';
import { expect, it } from 'vitest';
import { renderBlocks } from './blocks.js';
import { createReader } from './language.js';

it.each([
  ['', ''],
  ['&t=90', '&start=90'],
  ['&t=90s', '&start=90'],
  ['&t=1m30s', '&start=90'],
  ['&t=2m', '&start=120'],
  ['#t=1h2m3s', '&start=3723'],
  ['&start=15', '&start=15'],
])('a video with %j in its address starts there', (time, start) => {
  const url = `https://www.youtube.com/watch?v=M7lc1UVf-VE${time}`;
  const [frame] = renderBlocks([{ type: 'video', id: 'video', url }], '', createReader(fixture as Release), () => {});
  expect((frame as HTMLIFrameElement).src).toBe(`https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?rel=0${start}`);
});
