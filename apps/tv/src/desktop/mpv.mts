import * as childProcess from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as stream from 'node:stream';
import { z } from 'zod';
import { connectMpv } from './mpv-ipc.mjs';
import type { Track } from './local-contract.mjs';

const maxMediaMs = 7 * 24 * 60 * 60 * 1000;
const mediaTime = z.number().int().min(0).max(maxMediaMs);
const trackId = z.union([z.number().int().positive(), z.literal('no')]);
const absolutePath = z.string().max(2048).refine(value => path.isAbsolute(value) && !value.includes('\0') && !value.includes('://'));
const optionsSchema = z.object({
  executable: absolutePath,
  mediaPath: absolutePath,
  resumeMs: mediaTime.default(0),
}).strict();
const supportedContainers = new Set(['.mp4', '.mkv']);

type Exit = 'eof' | 'stopped' | 'failed';
type Launch = (executable: string, args: string[]) => childProcess.ChildProcess;
const launchChild: Launch = (executable, args) => childProcess.spawn(executable, args, {
  shell: false, stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
});

async function deadline<T>(result: Promise<T>, timeMs: number, failure: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      result,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(failure)), timeMs); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function openLocalMpv(input: unknown, launch: Launch = launchChild) {
  const { executable, mediaPath, resumeMs } = optionsSchema.parse(input);
  // Trusted adapter caller has already authorized the library root.
  const file = absolutePath.parse(await fs.realpath(mediaPath));
  if (!supportedContainers.has(path.extname(file).toLowerCase()) || !(await fs.stat(file)).isFile()) {
    throw new Error('Expected an approved local MP4 or MKV file');
  }

  const child = launch(executable, [
    '--config=no', '--terminal=no', '--load-scripts=no', '--ytdl=no',
    '--access-references=no', '--autoload-files=no', '--resume-playback=no',
    '--save-position-on-quit=no', '--idle=yes', '--pause=yes', '--input-ipc-client=fd://3',
    `--start=${resumeMs / 1000}`,
  ]);
  const connection = child.stdio[3];
  let exit: Exit = 'failed';
  let settleLoaded: (() => void) | undefined;
  let rejectLoaded: ((error: Error) => void) | undefined;
  let closing: Promise<void> | undefined;
  const closed = new Promise<void>(resolve => child.once('close', () => resolve()));
  const finished = closed.then(() => exit);

  function shutdown() {
    closing ??= (async () => {
      connection?.destroy();
      try {
        await deadline(closed, 500, 'Native player did not close');
      } catch {
        child.kill('SIGTERM');
        try {
          await deadline(closed, 500, 'Native player ignored shutdown');
        } catch {
          child.kill('SIGKILL');
          await deadline(closed, 500, 'Native player could not be reaped');
        }
      }
    })();
    return closing;
  }

  child.on('error', () => rejectLoaded?.(new Error('Native player could not start')));
  if (!(connection instanceof stream.Duplex)) {
    await shutdown();
    throw new Error('Native player IPC is unavailable');
  }

  const loaded = new Promise<void>((resolve, reject) => {
    settleLoaded = resolve;
    rejectLoaded = reject;
  });
  connection.once('close', () => {
    rejectLoaded?.(new Error('Native player disconnected before loading'));
    void shutdown().catch(() => { exit = 'failed'; });
  });

  const send = connectMpv(connection, event => {
    if (event.event === 'file-loaded') settleLoaded?.();
    if (event.event === 'end-file') {
      if (exit !== 'stopped' && event.reason === 'eof') exit = 'eof';
      rejectLoaded?.(new Error('Native player ended before loading'));
      void shutdown().catch(() => { exit = 'failed'; });
    }
  });

  try {
    await deadline(Promise.all([loaded, send(['loadfile', file, 'replace'])]), 5000, 'Native player did not load the file');
  } catch (error) {
    await shutdown();
    throw error;
  } finally {
    settleLoaded = undefined;
    rejectLoaded = undefined;
  }

  return {
    finished,
    async readPosition(): Promise<number> {
      const seconds = z.number().min(0).max(maxMediaMs / 1000).parse(await send(['get_property', 'time-pos']));
      return Math.round(seconds * 1000);
    },
    async readVideoInfo() {
      const [format, geometry] = await Promise.all([
        send(['get_property', 'video-format']),
        send(['get_property', 'video-params']),
      ]);
      const { w: width, h: height } = z.object({ w: z.number().int().positive(), h: z.number().int().positive() }).parse(geometry);
      return { format: z.string().min(1).max(64).parse(format), width, height };
    },
    async readTracks(): Promise<Track[]> {
      const track = z.object({
        id: z.number().int().positive(), type: z.string(), title: z.string().max(256).optional(),
        lang: z.string().max(64).optional(), selected: z.boolean().optional(),
      });
      const list = z.array(track).max(256).parse(await send(['get_property', 'track-list']));
      return list.flatMap<Track>(({ type, ...data }) => type === 'audio' || type === 'sub' ? [{ ...data, type }] : []);
    },
    async setPaused(value: unknown): Promise<void> {
      await send(['set_property', 'pause', z.boolean().parse(value)]);
    },
    async seekTo(positionMs: unknown): Promise<void> {
      await send(['seek', mediaTime.parse(positionMs) / 1000, 'absolute+exact']);
    },
    async setAudioTrack(track: unknown): Promise<void> {
      await send(['set_property', 'aid', trackId.parse(track)]);
    },
    async setSubtitleTrack(track: unknown): Promise<void> {
      await send(['set_property', 'sid', trackId.parse(track)]);
    },
    async setVolume(value: unknown): Promise<void> {
      await send(['set_property', 'volume', z.number().int().min(0).max(100).parse(value)]);
    },
    async setFullscreen(value: unknown): Promise<void> {
      await send(['set_property', 'fullscreen', z.boolean().parse(value)]);
    },
    async stop(): Promise<void> {
      if (!closing) exit = 'stopped';
      await shutdown();
    },
  };
}
