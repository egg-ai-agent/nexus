import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openProgressStore } from '../../../../services/core/src/persistence/progress';
import { openPlaybackBridge } from '../../../../services/core/src/playback/bridge';
import { createPlaybackCoordinator } from '../../../../services/core/src/playback/session';
import { verifyNativePlayback } from '../../../../tools/native-smoke.mjs';
import { openLocalMpv } from './mpv.mjs';
import { startNativePlayback } from './native-playback.mjs';
import { createLocalController } from './local-controller.mjs';

const fakeMpv = fileURLToPath(new URL('../../../../tests/fixtures/fake-mpv.mjs', import.meta.url));
const mediaId = 'original-clip';
const durationMs = 30_000;
const settings = { mediaId, executable: '/trusted/mpv' };
let store: ReturnType<typeof openProgressStore>;
let bridge: Awaited<ReturnType<typeof openPlaybackBridge>>;
let coordinator: ReturnType<typeof createPlaybackCoordinator>;
let directory: string;
const active: Awaited<ReturnType<typeof startNativePlayback>>[] = [];

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'nexus-playback-test-'));
  store = openProgressStore(':memory:');
  store.registerMedia({ mediaId, durationMs });
  coordinator = createPlaybackCoordinator(store);
  bridge = await openPlaybackBridge(coordinator);
});

afterEach(async () => {
  await Promise.all(active.splice(0).map(player => player.stop()));
  await bridge.close();
  store.close();
  await rm(directory, { recursive: true, force: true });
});

const openPlayer = (input: unknown) => openLocalMpv(input, (_executable, args) =>
  spawn(process.execPath, [fakeMpv, ...args], { stdio: ['ignore', 'ignore', 'ignore', 'pipe'] }));

function core() {
  return { path: bridge.path, token: bridge.token };
}

async function play(mode = 'normal', checkpointMs = 10_000) {
  const mediaPath = join(directory, `${mode}.mp4`);
  await writeFile(mediaPath, 'protocol test placeholder, not media');
  const resolveMediaPath = vi.fn(async () => mediaPath);
  const session = await startNativePlayback({ ...settings, core: core(), resolveMediaPath, checkpointMs }, openPlayer);
  active.push(session);
  expect(resolveMediaPath).toHaveBeenCalledExactlyOnceWith(mediaId);
  return session;
}

describe('PLAY-01 / PLAY-02 Core and native playback lifecycle', () => {
  it('resumes from SQLite, checkpoints the native position, and serializes concurrent stops', async () => {
    store.saveProgress({ mediaId, positionMs: 5000 });
    const writes = vi.spyOn(store, 'saveProgress');
    const first = await play('normal', 30);
    await expect.poll(() => writes.mock.calls[0]?.[0]).toEqual({ mediaId, positionMs: 5000 });
    await first.seekTo(8000);
    await expect.poll(() => store.readProgress(mediaId)?.positionMs).toBe(8000);

    const seek = first.seekTo(12_000);
    const stop = first.stop();
    await expect(first.seekTo(0)).rejects.toThrow(/closing/);
    await seek;
    await expect(Promise.all([stop, first.stop(), first.finished])).resolves.toEqual(['stopped', 'stopped', 'stopped']);
    expect(store.readProgress(mediaId)?.positionMs).toBe(12_000);
    const next = await vi.waitFor(() => play());
    await expect(next.stop()).resolves.toBe('stopped');
    expect(store.readProgress(mediaId)?.positionMs).toBe(12_000);
  });

  it('records the known duration at native EOF', async () => {
    const session = await play('eof');
    await session.setPaused(false);
    await expect(session.finished).resolves.toBe('eof');
    expect(store.readProgress(mediaId)).toMatchObject({ positionMs: durationMs, watched: true });
  });

  it('stops the child if Core disconnects and preserves its previous checkpoint', async () => {
    const session = await play('normal', 30);
    await session.seekTo(9000);
    await expect.poll(() => store.readProgress(mediaId)?.positionMs).toBe(9000);
    await bridge.close();
    await expect(session.finished).resolves.toBe('failed');
    expect(store.readProgress(mediaId)?.positionMs).toBe(9000);
    expect(coordinator.start(mediaId).resumeMs).toBe(9000);
  });

  it('reports a failed final save without overwriting the previous checkpoint', async () => {
    store.saveProgress({ mediaId, positionMs: 8000 });
    const session = await play();
    await session.seekTo(12_000);
    vi.spyOn(store, 'saveProgress').mockImplementationOnce(() => { throw new Error('write unavailable'); });
    await expect(session.stop()).resolves.toBe('failed');
    expect(store.readProgress(mediaId)?.positionMs).toBe(8000);
    const recovered = await vi.waitFor(() => play());
    await expect(recovered.stop()).resolves.toBe('stopped');
    expect(store.readProgress(mediaId)?.positionMs).toBe(8000);
  });

  it('abandons the Core lease after native startup failure', async () => {
    await expect(play('load-error')).rejects.toThrow(/ended before loading/);
    const recovered = await vi.waitFor(() => play());
    await expect(recovered.stop()).resolves.toBe('stopped');
  });

  it('does not resolve a media source before authenticating with Core', async () => {
    const resolveMediaPath = vi.fn(async () => '/irrelevant.mp4');
    const { path, token } = core();
    const invalid = (token.startsWith('0') ? '1' : '0') + token.slice(1);
    await expect(startNativePlayback({ ...settings, core: { path, token: invalid }, resolveMediaPath }, openPlayer))
      .rejects.toThrow(/authentication failed/);
    expect(resolveMediaPath).not.toHaveBeenCalled();
  });

  it('runs the target verification harness against the protocol double', async () => {
    await writeFile(join(directory, 'smoke.mp4'), 'protocol test placeholder, not media');
    const result = await verifyNativePlayback({
      executable: '/trusted/mpv', root: directory, fixture: 'smoke.mp4', durationMs: 12_000,
    }, openPlayer);
    expect(result.seekMs).toBe(4800);
    expect(result.video).toEqual({ format: 'h264', width: 1920, height: 1080 });
    expect(result.playedMs).toBeGreaterThanOrEqual(result.seekMs + 750);
    expect(Math.abs(result.resumedMs - result.savedMs)).toBeLessThanOrEqual(500);
  });

  it('does not pass the smoke check with a wrong-sized decoded video', async () => {
    await writeFile(join(directory, 'wrong-video.mp4'), 'protocol test placeholder, not media');
    await expect(verifyNativePlayback({
      executable: '/trusted/mpv', root: directory, fixture: 'wrong-video.mp4', durationMs: 12_000,
    }, openPlayer)).rejects.toThrow(/1920×1080 H.264/);
  });

  it('rejects parent traversal and symlink escape before launching a player', async () => {
    const root = join(directory, 'approved');
    const outside = join(directory, 'outside.mp4');
    await mkdir(root);
    await writeFile(outside, 'not approved');
    await symlink(outside, join(root, 'alias.mp4'));
    const launch = vi.fn(openPlayer);
    for (const fixture of ['../outside.mp4', 'alias.mp4']) {
      await expect(verifyNativePlayback({ executable: '/trusted/mpv', root, fixture, durationMs: 12_000 }, launch))
        .rejects.toThrow(/inside the fixture directory/);
    }
    expect(launch).not.toHaveBeenCalled();
  });

  it('plays only IDs from approved roots, selects native tracks and restores desktop focus', async () => {
    const file = 'normal.mp4';
    await writeFile(join(directory, file), 'protocol test placeholder');
    const restoreFocus = vi.fn();
    const controller = await createLocalController({
      core: core(), positions: {},
      library: {
        executable: '/trusted/mpv', roots: { main: directory },
        items: [{ id: mediaId, title: 'Approved clip', root: 'main', file, durationMs }],
      },
    }, restoreFocus, options => startNativePlayback(options, openPlayer));
    try {
      expect(await controller.command({ action: 'play', id: mediaId, path: '/unapproved.mp4' }))
        .toMatchObject({ active: null });
      expect(await controller.command({ action: 'play', id: mediaId }))
        .toMatchObject({ active: mediaId, paused: false, tracks: expect.arrayContaining([{ id: 1, title: 'Main', type: 'audio', selected: true }]) });
      expect(await controller.command({ action: 'audio', id: 2 })).toMatchObject({
        tracks: expect.arrayContaining([{ id: 2, title: 'Commentary', type: 'audio', selected: true }]),
      });
      expect(await controller.command({ action: 'subtitle', id: 'no' })).toMatchObject({
        tracks: expect.arrayContaining([{ id: 1, lang: 'en', type: 'sub', selected: false }]),
      });
      await controller.command({ action: 'seek', delta: 10_000 });
      expect(await controller.command({ action: 'stop' })).toMatchObject({ active: null, positions: { [mediaId]: 10_000 } });
      expect(restoreFocus).toHaveBeenCalledTimes(1);
    } finally {
      await controller.close();
    }
  });

  it('redacts an approved entry whose file is replaced with an outside symlink', async () => {
    const root = join(directory, 'approved');
    await mkdir(root);
    await writeFile(join(directory, 'outside.mp4'), 'outside');
    await symlink(join(directory, 'outside.mp4'), join(root, 'alias.mp4'));
    const controller = await createLocalController({
      core: core(), positions: {},
      library: {
        executable: '/trusted/mpv', roots: { main: root },
        items: [{ id: mediaId, title: 'Approved clip', root: 'main', file: 'alias.mp4', durationMs }],
      },
    }, () => {}, options => startNativePlayback(options, openPlayer));
    try {
      expect(await controller.command({ action: 'play', id: mediaId })).toMatchObject({
        active: null, error: 'The playback request failed. Check that this approved file and mpv are available.',
      });
    } finally {
      await controller.close();
    }
  });

  it('saves the active position when the desktop controller closes', async () => {
    await writeFile(join(directory, 'normal.mp4'), 'protocol test placeholder');
    const restoreFocus = vi.fn();
    const controller = await createLocalController({
      core: core(), positions: {},
      library: {
        executable: '/trusted/mpv', roots: { main: directory },
        items: [{ id: mediaId, title: 'Approved clip', root: 'main', file: 'normal.mp4', durationMs }],
      },
    }, restoreFocus, options => startNativePlayback(options, openPlayer));
    try {
      await controller.command({ action: 'play', id: mediaId });
      await controller.command({ action: 'seek', delta: 10_000 });
    } finally {
      await controller.close();
    }
    expect(store.readProgress(mediaId)?.positionMs).toBe(10_000);
    expect(restoreFocus).not.toHaveBeenCalled();
  });
});
