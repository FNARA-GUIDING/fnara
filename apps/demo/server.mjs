// A small website that uses the SDK the way a customer does: the real snippet, with the SDK and the release
// on another origin. `localhost` is the website and `127.0.0.1` stands in for the CDN, on the same port.
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.DEMO_PORT ?? 4300);
const SITE = `http://localhost:${PORT}`;
const CDN = `http://127.0.0.1:${PORT}`;
const PROJECT_KEY = 'pk_demo_local';

/** What the stand-in API got, for the tests. */
const received = [];
const MAX_RECEIVED = 2000;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

/** Pages of the single-page app. Each has a template in `index.html`. */
const APP_PAGES = ['/home', '/projects', '/calendar', '/settings/team', '/settings/look'];
const pages = { ...Object.fromEntries(APP_PAGES.map((path) => [path, 'index.html'])), '/ar': 'arabic.html', '/strict': 'strict.html', '/hash': 'hash.html' };

const resolve = (specifier) => fileURLToPath(import.meta.resolve(specifier));
const siteFile = (name) => fileURLToPath(new URL(`site/${name}`, import.meta.url));

/**
 * All that a site with a strict policy has to allow for the SDK: the nonce on the snippet, reading from the CDN,
 * sending to the API (here the same address as the CDN), the address of the pictures in its guides, and YouTube when a guide has a video.
 */
const strictPolicy = (nonce) =>
  [
    "default-src 'none'",
    "base-uri 'none'",
    "img-src 'self' https://cdn.example.com",
    'frame-src https://www.youtube-nocookie.com',
    "style-src 'self'",
    `script-src 'nonce-${nonce}'`,
    `connect-src ${CDN}`,
  ].join('; ');

/** `?referrer=no-referrer` gives a page that referrer policy, for the tests. */
async function page(path, referrer) {
  const nonce = randomBytes(16).toString('base64');
  const snippet = (await readFile(resolve('@fnara/sdk/snippet.html'), 'utf8'))
    .replace('SDK_URL', `${CDN}/fnara.js`)
    .replace('PROJECT_KEY', PROJECT_KEY)
    .replace('POINTER_URL', `${CDN}/pointer.json`)
    .replace('API_URL', CDN);
  const html = await readFile(siteFile(pages[path]), 'utf8');
  return {
    body: html.replace('<!-- fnara snippet -->', () => snippet).replaceAll('<script', `<script nonce="${nonce}"`),
    headers: {
      ...(path === '/strict' && { 'content-security-policy': strictPolicy(nonce) }),
      ...(referrer && { 'referrer-policy': referrer }),
    },
  };
}

async function cdnFile(path) {
  if (path === '/pointer.json' || path === '/release.json') {
    // The articles of the example are in `site/articles`.
    const text = (await readFile(resolve('@fnara/contracts/fixtures/release.json'), 'utf8')).replaceAll('https://cdn.example.com/articles/', `${CDN}/articles/`);
    if (path === '/release.json') return text;
    // The SDK keeps a release by its address, so an edited fixture needs a new one.
    const version = createHash('sha256').update(text).digest('hex').slice(0, 12);
    return JSON.stringify({ release: JSON.parse(text).number, url: `${CDN}/release.json?v=${version}` });
  }
  if (/^\/articles\/[\w.-]+\.json$/.test(path)) return readFile(siteFile(path.slice(1))).catch(() => undefined);
  // The studio is served from the same folder as the files of the SDK.
  if (path === '/fnara-studio.js') return readFile(resolve('@fnara/studio/dist/fnara-studio.js'));
  if (/^\/fnara[\w-]*\.js$/.test(path)) return readFile(resolve(`@fnara/sdk/dist${path}`));
}

/**
 * A stand-in for `/sdk/*` of the API: it takes everything from the website and knows nobody's progress. Like the API,
 * it turns away any other `Origin`, also `null`. `GET /received` shows the tests what arrived. The body is
 * `text/plain`, so the browser asks no permission first.
 */
async function api(request, path) {
  const json = { 'content-type': 'application/json' };
  if (path === '/received') return { headers: { ...json, 'access-control-allow-origin': '*' }, body: JSON.stringify(received) };
  if (request.method !== 'POST' || !['/sdk/events', '/sdk/identify', '/sdk/article-feedback', '/sdk/update-reaction'].includes(path)) return;
  // Without CORS headers, as the API answers a website that it does not know.
  if (request.headers.origin !== SITE) return { status: 403, headers: json, body: '{}' };
  const headers = { ...json, 'access-control-allow-origin': SITE };
  let text = '';
  for await (const chunk of request.setEncoding('utf8')) text += chunk;
  const body = JSON.parse(text);
  received.push({ path, type: request.headers['content-type'], body });
  received.splice(0, received.length - MAX_RECEIVED);
  if (path === '/sdk/article-feedback' || path === '/sdk/update-reaction') return { status: 204, headers };
  if (path === '/sdk/identify') return { headers, body: JSON.stringify({ progress: [] }) };
  return { status: 202, headers, body: JSON.stringify({ accepted: body.events.length, refused: 0 }) };
}

async function answer(request, path, query) {
  const { host } = request.headers;
  if (host === new URL(CDN).host) {
    const fromApi = await api(request, path);
    if (fromApi) return fromApi;
    const body = await cdnFile(path);
    return body && { body, headers: { 'access-control-allow-origin': '*' } };
  }
  if (path === '/') return { status: 302, headers: { location: '/home' } };
  if (Object.hasOwn(pages, path)) {
    const referrer = query.get('referrer');
    return page(path, ['no-referrer', 'same-origin'].includes(referrer) ? referrer : undefined);
  }
  if (path === '/app.js' || path === '/style.css') return { body: await readFile(siteFile(path.slice(1))) };
}

createServer(async (request, response) => {
  try {
    // An address such as `//` cannot be parsed, and an error outside this `try` would stop the server.
    const url = URL.parse(request.url ?? '/', SITE);
    if (!url) return void response.writeHead(400, { 'content-type': 'text/plain' }).end('Bad address');
    const { pathname, searchParams } = url;
    const { status = 200, headers = {}, body } = (await answer(request, pathname, searchParams)) ?? { status: 404, body: 'Not found' };
    const type = status === 404 ? 'text/plain' : (TYPES[extname(pathname)] ?? 'text/html');
    // Not `no-store`: then the browser never keeps a page for its back button, which most sites allow.
    response.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-cache', ...headers }).end(body);
  } catch (error) {
    console.error(error);
    response.writeHead(500, { 'content-type': 'text/plain' }).end('The demo site failed. Is the SDK built?');
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Demo site: ${SITE}`));
