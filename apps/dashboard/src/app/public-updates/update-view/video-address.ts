const VIDEO_ID = /(?:[?&]v=|\/(?:embed|shorts|live)\/|youtu\.be\/)([\w-]{11})/;
/** Seconds, or a time such as `1h2m3s`. */
const VIDEO_START = /[?&#](?:t|start)=(?:(\d+)h)?(?:(\d+)m)?(\d+)?/;

/** The player for a YouTube address, as the SDK builds it (`video` in apps/sdk/src/blocks.ts). Null for any other address. */
export function videoAddress(url: string): string | null {
  const id = VIDEO_ID.exec(url)?.[1];
  if (!id) return null;
  const [, hours = 0, minutes = 0, seconds = 0] = VIDEO_START.exec(url) ?? [];
  const start = +hours * 3600 + +minutes * 60 + +seconds;
  return `https://www.youtube-nocookie.com/embed/${id}?rel=0${start ? `&start=${start}` : ''}`;
}
