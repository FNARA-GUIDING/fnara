import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { loadEnv } from './env.js';
import { Storage } from './storage.js';

let server: Server;
async function start(answer: RequestListener): Promise<Storage> {
  server = createServer(answer);
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
  const { port } = server.address() as AddressInfo;
  return new Storage(loadEnv({ API_DATABASE_URL: 'postgres://fnara_api:x@127.0.0.1:1/x', SUPABASE_URL: `http://127.0.0.1:${port}`, SUPABASE_SERVICE_ROLE_KEY: 'key' }));
}
afterEach(() => {
  vi.restoreAllMocks();
  server.closeAllConnections();
  server.close();
});

const CALLS: [string, (storage: Storage) => Promise<unknown>][] = [
  ['reading a file', (storage) => storage.read('uploads', 'a')],
  ['listing files', (storage) => storage.list('uploads', 'a')],
  ['making an upload address', (storage) => storage.uploadUrl('uploads', 'a')],
];

describe('Storage that stops halfway through its answer', () => {
  it.each(CALLS)('is unavailable when the connection breaks: %s', async (_, call) => {
    const storage = await start((_request, response) => {
      response.writeHead(200, { 'content-length': 100 });
      response.write('{', () => response.destroy());
    });
    await expect(call(storage)).rejects.toMatchObject({ code: 'unavailable' });
  });

  it.each([200, 500])('is unavailable when nothing more comes after status %s', async (status) => {
    const short = AbortSignal.timeout(300);
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(short);
    const storage = await start((_request, response) => void response.writeHead(status, { 'content-length': 100 }).write('{'));
    await expect(storage.read('uploads', 'a')).rejects.toMatchObject({ code: 'unavailable' });
  });
});

describe('Storage.read', () => {
  it('gives the file, or undefined when there is none', async () => {
    let storage = await start((_request, response) => void response.end(Buffer.from([0, 255, 1])));
    expect(await storage.read('uploads', 'a')).toEqual(Buffer.from([0, 255, 1]));
    server.close();
    storage = await start((_request, response) => void response.writeHead(400).end('{"statusCode":"404"}'));
    expect(await storage.read('uploads', 'a')).toBeUndefined();
  });
});

describe('Storage.write', () => {
  it('can refuse to replace a file, and says how long to keep it', async () => {
    const seen: unknown[] = [];
    const storage = await start(({ headers }, response) => {
      seen.push([headers['x-upsert'], headers['cache-control']]);
      response.end('{}');
    });
    await storage.write('assets', 'a', Buffer.from('a'), 'image/png');
    await storage.write('releases', 'a', Buffer.from('{}'), 'application/json', { replace: false, maxAgeSeconds: 30 });
    expect(seen).toEqual([['true', 'max-age=31536000'], ['false', 'max-age=30']]);
  });
});
