import { type AddressInfo, createServer, type Server, type Socket } from 'node:net';
import { Database } from './database.js';
import { loadEnv } from './env.js';
import { captureLogs } from './testing/test-app.js';

// A server that speaks just enough of the Postgres protocol to break in the middle of it.
const message = (type: string, body: Buffer | string = '') => {
  const length = Buffer.alloc(4);
  length.writeInt32BE(4 + Buffer.byteLength(body));
  return Buffer.concat([Buffer.from(type), length, Buffer.from(body)]);
};
const READY = message('Z', 'I');
const done = (tag: string) => Buffer.concat([message('C', `${tag}\0`), READY]);
const failed = (severity: string, code: string) => message('E', `S${severity}\0C${code}\0Mstopped\0\0`);

type Answer = (socket: Socket, statement: string) => void;
const silence: Answer = () => undefined;

let server: Server;
let db: Database;
let logs: ReturnType<typeof captureLogs>;
/** The statements of each connection, in order. */
let connections: { socket: Socket; statements: string[] }[];

/** `answers[0]` is for the first connection, and so on. The last one also serves later connections. */
async function start(...answers: Answer[]) {
  connections = [];
  server = createServer((socket) => {
    const answer = answers[Math.min(connections.length, answers.length - 1)]!;
    const statements: string[] = [];
    connections.push({ socket, statements });
    socket.on('error', () => undefined);
    socket.once('data', () => {
      socket.write(Buffer.concat([message('R', Buffer.alloc(4)), READY]));
      socket.on('data', (data) => {
        if (String.fromCharCode(data[0]!) !== 'Q') return;
        const statement = data.toString('utf8', 5, data.length - 1);
        statements.push(statement);
        answer(socket, statement);
      });
    });
  });
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
  const { port } = server.address() as AddressInfo;
  db = new Database(loadEnv({ API_DATABASE_URL: `postgres://fnara_api:x@127.0.0.1:${port}/x`, SUPABASE_URL: 'http://auth.test' }));
}

/** Lets `seconds` pass once the server has received `statement`. */
async function wait(statement: string, seconds: number) {
  await vi.waitFor(() => expect(connections[0]?.statements).toContain(statement));
  await vi.advanceTimersByTimeAsync(seconds * 1000);
}

const healthy: Answer = (socket, statement) => socket.write(done(statement.toUpperCase()));

beforeEach(() => {
  logs = captureLogs();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(async () => {
  vi.useRealTimers();
  for (const { socket } of connections) socket.destroy();
  server.close();
  await db.onApplicationShutdown();
  logs.stop();
});

describe('a server that stops answering', () => {
  it('holds a statement for 20 seconds, and its connection is closed', async () => {
    await start(silence, healthy);
    const result = expect(db.query('select')).rejects.toMatchObject({ status: 503, code: 'unavailable' });
    await wait('select', 20);
    await result;
    await vi.waitFor(() => expect(connections[0]!.socket.destroyed).toBe(true));
    expect(connections[0]!.statements).toEqual(['select']);
    await expect(db.query('select')).resolves.toEqual([]);
    expect(connections).toHaveLength(2);
  });

  it('holds a transaction no longer than that', async () => {
    await start((socket, statement) => statement === 'begin' && healthy(socket, statement), healthy);
    const result = expect(db.transaction((tx) => tx.query('select'))).rejects.toMatchObject({ status: 503 });
    await wait('select', 20);
    await result;
    expect(connections[0]!.statements).toEqual(['begin', 'select']);
  });

  it('holds a transaction that asked for more time only that long', async () => {
    await start((socket, statement) => statement !== 'select' && healthy(socket, statement), healthy);
    const settled = vi.fn();
    const result = expect(db.transaction((tx) => tx.query('select'), { seconds: 60 }).finally(settled)).rejects.toMatchObject({ status: 503 });
    await wait('select', 64);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    await result;
    expect(connections[0]!.statements).toEqual(['begin', "set local statement_timeout = '60s'", 'select']);
  });

  it('is not used again when only the rollback fails', async () => {
    const failure = new Error('stop');
    await start((socket, statement) => statement === 'begin' && healthy(socket, statement), healthy);
    const result = expect(db.transaction(() => Promise.reject(failure))).rejects.toBe(failure);
    await wait('rollback', 20);
    await result;
    await expect(db.query('select')).resolves.toEqual([]);
    expect(connections).toHaveLength(2);
  });
});

describe('a connection that ends', () => {
  it.each<[string, Answer]>([
    ['without a word', (socket) => socket.destroy()],
    ['with a reset', (socket) => socket.resetAndDestroy()],
    ['because the server shuts down', (socket) => socket.end(failed('FATAL', '57P01'))],
  ])('%s gives 503, and the next call gets another', async (_, end) => {
    await start((socket, statement) => (statement === 'begin' ? healthy : end)(socket, statement), end, healthy);
    await expect(db.transaction((tx) => tx.query('select'))).rejects.toMatchObject({ status: 503 });
    await expect(db.query('select')).rejects.toMatchObject({ status: 503 });
    await expect(db.query('select')).resolves.toEqual([]);
    expect(connections.map((c) => c.statements)).toEqual([['begin', 'select'], ['select'], ['select']]);
  });
});

it('keeps the connection after a statement that fails', async () => {
  await start((socket, statement) => (statement === 'wrong' ? socket.write(Buffer.concat([failed('ERROR', '42601'), READY])) : healthy(socket, statement)));
  await expect(db.query('wrong')).rejects.toMatchObject({ code: '42601' });
  await expect(db.query('select')).resolves.toEqual([]);
  expect(connections).toHaveLength(1);
});

describe('a transaction that a lock stops', () => {
  const stopped = (code: string) => Buffer.concat([failed('ERROR', code), READY]);

  it.each(['40P01', '55P03'])('runs again after %s', async (code) => {
    let failures = 2;
    await start((socket, statement) => (statement === 'select' && failures-- > 0 ? socket.write(stopped(code)) : healthy(socket, statement)));
    await expect(db.transactionWithRetry((tx) => tx.query('select'))).resolves.toEqual([]);
    expect(connections.map((c) => c.statements)).toEqual([['begin', 'select', 'rollback', 'begin', 'select', 'rollback', 'begin', 'select', 'commit']]);
  });

  it('gives 503 after the third time', async () => {
    await start((socket, statement) => (statement === 'select' ? socket.write(stopped('40P01')) : healthy(socket, statement)));
    await expect(db.transactionWithRetry((tx) => tx.query('select'))).rejects.toMatchObject({ status: 503 });
    expect(connections[0]!.statements.filter((statement) => statement === 'begin')).toHaveLength(3);
  });

  it('does not run again after another error', async () => {
    await start((socket, statement) => (statement === 'select' ? socket.write(stopped('23505')) : healthy(socket, statement)));
    await expect(db.transactionWithRetry((tx) => tx.query('select'))).rejects.toMatchObject({ code: '23505' });
    expect(connections[0]!.statements).toEqual(['begin', 'select', 'rollback']);
  });
});
