import { once } from 'node:events';
import { stat } from 'node:fs/promises';
import { createConnection } from 'node:net';
import type { Socket } from 'node:net';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { openProgressStore } from '../persistence/progress';
import { openPlaybackBridge } from './bridge';
import { createPlaybackCoordinator } from './session';

const fixture = { mediaId: 'fixture', durationMs: 40_000 };
const started = z.object({ value: z.object({ sessionId: z.uuid(), resumeMs: z.number() }) });
const sockets = new Set<Socket>();
let store: ReturnType<typeof openProgressStore>;
let coordinator: ReturnType<typeof createPlaybackCoordinator>;
let bridge: Awaited<ReturnType<typeof openPlaybackBridge>>;
let closeBridge: (() => Promise<void>) | undefined;

beforeEach(async () => {
  store = openProgressStore(':memory:');
  store.registerMedia(fixture);
  coordinator = createPlaybackCoordinator(store);
  bridge = await openPlaybackBridge(coordinator);
  closeBridge = bridge.close;
});

afterEach(async () => {
  for (const socket of sockets) socket.destroy();
  sockets.clear();
  try {
    await closeBridge?.();
  } finally {
    closeBridge = undefined;
    store.close();
  }
});

async function connect() {
  const socket = createConnection(bridge.path);
  sockets.add(socket);
  socket.on('error', () => socket.destroy());
  const lines = createInterface({ input: socket, crlfDelay: Infinity })[Symbol.asyncIterator]();
  await once(socket, 'connect');

  async function read(): Promise<unknown> {
    const next = await lines.next();
    if (next.done) throw new Error('Bridge closed before responding');
    return JSON.parse(next.value) as unknown;
  }

  const send = (message: object) => socket.write(JSON.stringify(message) + '\n');
  const auth = () => send({ version: 1, token: bridge.token });
  const request = (id: number, command: object) => send({ id, command });
  return { socket, read, auth, request };
}

describe('PLAY-01 / PLAY-02 private player bridge', () => {
  it('requires credentials before commands and rejects another authenticated client', async () => {
    const denied = await connect();
    denied.socket.write(JSON.stringify({ version: 1, token: '0'.repeat(64) }) + '\n'
      + JSON.stringify({ version: 1, token: bridge.token }) + '\n');
    expect(await denied.read()).toEqual({ ok: false, error: 'UNAUTHORIZED' });
    await expect(denied.read()).rejects.toThrow(/closed/);

    const primary = await connect();
    primary.auth();
    expect(await primary.read()).toEqual({ ok: true, version: 1 });
    const secondary = await connect();
    secondary.auth();
    expect(await secondary.read()).toEqual({ ok: false, error: 'BRIDGE_BUSY' });
    await expect(secondary.read()).rejects.toThrow(/closed/);
  });

  it('reassembles split frames and handles multiple ordered requests on a stream', async () => {
    const client = await connect();
    const authentication = JSON.stringify({ version: 1, token: bridge.token });
    client.socket.write(authentication.slice(0, 17));
    client.socket.write(authentication.slice(17) + '\n' + JSON.stringify({
      id: 1, command: { operation: 'start', mediaId: fixture.mediaId },
    }) + '\n');
    expect(await client.read()).toEqual({ ok: true, version: 1 });
    const { value: { sessionId } } = started.parse(await client.read());

    client.request(2, { operation: 'report', report: { sessionId, sequence: 2, positionMs: 12_000, kind: 'stop' } });
    expect(await client.read()).toMatchObject({ id: 2, ok: true, value: { status: 'saved' } });
    client.request(3, { operation: 'start', mediaId: fixture.mediaId });
    expect(started.parse(await client.read()).value.resumeMs).toBe(12_000);
    client.request(4, { operation: 'report', report: { sessionId, sequence: 3, positionMs: 0, kind: 'checkpoint' } });
    expect(await client.read()).toEqual({ id: 4, ok: false, error: 'NOT_SESSION_OWNER' });
    expect(store.readProgress(fixture.mediaId)?.positionMs).toBe(12_000);
  });

  it('redacts storage failures and permits a retry of the final report', async () => {
    const client = await connect();
    client.auth();
    await client.read();
    client.request(1, { operation: 'start', mediaId: fixture.mediaId });
    const { value: { sessionId } } = started.parse(await client.read());
    const stop = { operation: 'report', report: { sessionId, sequence: 1, positionMs: 10_000, kind: 'stop' } };
    vi.spyOn(store, 'saveProgress').mockImplementationOnce(() => { throw new Error('private database details'); });

    client.request(2, stop);
    expect(await client.read()).toEqual({ id: 2, ok: false, error: 'REQUEST_FAILED' });
    client.request(3, stop);
    expect(await client.read()).toMatchObject({ id: 3, ok: true, value: { status: 'saved' } });
  });

  it('abandons a disconnected player without discarding its durable checkpoint', async () => {
    const client = await connect();
    client.auth();
    await client.read();
    client.request(1, { operation: 'start', mediaId: fixture.mediaId });
    const { value: { sessionId } } = started.parse(await client.read());
    client.request(2, { operation: 'report', report: { sessionId, sequence: 1, positionMs: 7_000, kind: 'checkpoint' } });
    expect(await client.read()).toMatchObject({ ok: true });
    client.socket.destroy();

    const replacement = await vi.waitFor(() => coordinator.start(fixture.mediaId));
    expect(replacement.resumeMs).toBe(7_000);
    expect(replacement.sessionId).not.toBe(sessionId);
  });

  it('rejects extra command fields and disconnects on oversized frames', async () => {
    const client = await connect();
    client.auth();
    await client.read();
    client.request(1, { operation: 'start', mediaId: fixture.mediaId, path: '/private/locator' });
    expect(await client.read()).toEqual({ ok: false, error: 'INVALID_REQUEST' });

    const closed = once(client.socket, 'close');
    client.socket.write('x'.repeat(4097));
    await closed;
  });

  it('restricts the socket directory and removes it on idempotent shutdown', async () => {
    const directory = dirname(bridge.path);
    expect((await stat(directory)).mode & 0o777).toBe(0o700);
    expect((await stat(bridge.path)).isSocket()).toBe(true);
    await Promise.all([bridge.close(), bridge.close()]);
    await expect(stat(directory)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
