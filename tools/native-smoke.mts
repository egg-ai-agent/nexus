import { realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { startNativePlayback } from '../apps/tv/src/desktop/native-playback.mjs';
import { openLocalMpv } from '../apps/tv/src/desktop/mpv.mjs';
import { openProgressStore } from '../services/core/src/persistence/progress.js';
import { openPlaybackBridge } from '../services/core/src/playback/bridge.js';
import { createPlaybackCoordinator } from '../services/core/src/playback/session.js';

const mediaId = 'native-smoke-fixture';
const optionsSchema = z.object({
  executable: z.string().refine(isAbsolute),
  root: z.string().refine(isAbsolute),
  fixture: z.string().min(1).refine(value => !isAbsolute(value)),
  durationMs: z.number().int().min(8000).max(60_000),
}).strict();

export async function resolveSmokeFixture(root: string, fixture: string) {
  const directory = await realpath(root);
  const file = await realpath(resolve(directory, fixture));
  const entry = relative(directory, file);
  if (!entry || entry === '..' || entry.startsWith(`..${sep}`) || isAbsolute(entry) || !(await stat(file)).isFile()) {
    throw new Error('Smoke fixture must be a file inside the fixture directory');
  }
  return file;
}

async function waitForPosition(read: () => Promise<number>, accept: (position: number) => boolean) {
  const deadline = performance.now() + 3500;
  do {
    // mpv may briefly have no position while loading or seeking.
    const position = await read().catch(() => undefined);
    if (position !== undefined && accept(position)) return position;
    await delay(50);
  } while (performance.now() < deadline);
  throw new Error('Native player did not reach the expected position');
}

export async function verifyNativePlayback(input: unknown, openPlayer = openLocalMpv) {
  const { executable, root, fixture, durationMs } = optionsSchema.parse(input);
  const mediaPath = await resolveSmokeFixture(root, fixture);
  const store = openProgressStore(':memory:');
  try {
    store.registerMedia({ mediaId, durationMs });
    const coordinator = createPlaybackCoordinator(store);
    async function testSession<T>(test: (session: Awaited<ReturnType<typeof startNativePlayback>>) => Promise<T>) {
      const bridge = await openPlaybackBridge(coordinator);
      try {
        const session = await startNativePlayback({
          core: { path: bridge.path, token: bridge.token },
          executable,
          mediaId,
          resolveMediaPath: async () => mediaPath,
        }, openPlayer);
        let result: T;
        let completion;
        try {
          result = await test(session);
        } finally {
          completion = await session.stop();
        }
        if (completion !== 'stopped') throw new Error('Native session did not save and stop cleanly');
        return result;
      } finally {
        await bridge.close();
      }
    }

    const seekMs = Math.floor(durationMs * 0.4);
    const { playedMs, video } = await testSession(async session => {
      await session.seekTo(seekMs);
      await waitForPosition(session.readPosition, value => Math.abs(value - seekMs) <= 500);
      await session.setPaused(false);
      const observed = await waitForPosition(session.readPosition, value => value >= seekMs + 750);
      await session.setPaused(true);
      const video = await session.readVideoInfo();
      const { format, width, height } = video;
      if (format !== 'h264' || width !== 1920 || height !== 1080) {
        throw new Error('Expected a decoded 1920×1080 H.264 video');
      }
      return { playedMs: observed, video };
    });

    const saved = store.readProgress(mediaId);
    if (!saved || saved.positionMs < playedMs - 500 || saved.watched) throw new Error('Unexpected saved playback position');
    const resumedMs = await testSession(session =>
      waitForPosition(session.readPosition, value => Math.abs(value - saved.positionMs) <= 500));
    return { video, seekMs, playedMs, savedMs: saved.positionMs, resumedMs };
  } finally {
    store.close();
  }
}

if (import.meta.main) {
  const [executable, root, fixture, duration] = process.argv.slice(2);
  if (process.argv.length !== 6) {
    console.error('Usage: npm run verify:native -- <absolute mpv executable> <absolute fixture directory> <relative fixture file> <duration in ms>');
    process.exitCode = 1;
  } else {
    try {
      const result = await verifyNativePlayback({ executable, root, fixture, durationMs: Number(duration) });
      console.log(JSON.stringify({ status: 'passed', ...result }));
    } catch {
      console.error('Native verification failed: check the configured mpv, fixture directory, media duration and display session.');
      process.exitCode = 1;
    }
  }
}
