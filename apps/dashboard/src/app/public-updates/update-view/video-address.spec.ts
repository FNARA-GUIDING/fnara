import { videoAddress } from './video-address';

it('plays only YouTube, from the second in the address', () => {
  expect(videoAddress('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&start=65');
  expect(videoAddress('https://youtu.be/dQw4w9WgXcQ')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0');
  expect(videoAddress('https://evil.example/player')).toBeNull();
});
