import { z } from 'zod';
import { openCorePlayerClient } from './core-player-client.mjs';
import { openLocalMpv } from './mpv.mjs';

type Completion = 'stopped' | 'eof' | 'failed';
type Options = {
  core: { path: string; token: string };
  mediaId: string;
  executable: string;
  resolveMediaPath: (mediaId: string) => Promise<string>;
  checkpointMs?: number;
};

export async function startNativePlayback(options: Options, openPlayer = openLocalMpv) {
  const interval = z.number().int().min(20).max(60_000).parse(options.checkpointMs ?? 10_000);
  const client = await openCorePlayerClient(options.core);
  let lease: Awaited<ReturnType<typeof client.start>>;
  let native: Awaited<ReturnType<typeof openPlayer>>;
  try {
    lease = await client.start(options.mediaId);
    const mediaPath = await options.resolveMediaPath(lease.mediaId);
    native = await openPlayer({ executable: options.executable, mediaPath, resumeMs: lease.resumeMs });
  } catch (error) {
    await client.close();
    throw error;
  }

  let sequence = 0;
  let timer: NodeJS.Timeout | undefined;
  let checkpoint = Promise.resolve();
  let finalizing = false;
  let progress: { positionMs: number; watched: boolean } | undefined;
  const controls = new Set<Promise<void>>();
  let resolveFinished!: (completion: Completion) => void;
  const finished = new Promise<Completion>(resolve => { resolveFinished = resolve; });

  async function save(kind: 'checkpoint' | 'stop', positionMs: number) {
    const bounded = Math.min(positionMs, lease.durationMs);
    progress = await client.report({ kind, positionMs: bounded, sequence: sequence + 1, sessionId: lease.sessionId });
    sequence++;
  }

  function finalize(reason: Completion) {
    if (finalizing) return finished;
    finalizing = true;
    clearTimeout(timer);
    void (async () => {
      let completion = reason;
      try {
        await checkpoint;
        if (reason === 'stopped') {
          await Promise.allSettled(controls);
          await native.setPaused(true);
          await save('stop', await native.readPosition());
        } else if (reason === 'eof') {
          await save('stop', lease.durationMs);
        }
      } catch {
        completion = 'failed';
      } finally {
        try {
          await native.stop();
        } catch {
          completion = 'failed';
        } finally {
          await client.close();
          resolveFinished(completion);
        }
      }
    })();
    return finished;
  }

  function control(command: (value: unknown) => Promise<void>) {
    return async (value: unknown) => {
      if (finalizing) throw new Error('Playback is closing');
      const pending = command(value);
      controls.add(pending);
      try {
        await pending;
      } finally {
        controls.delete(pending);
      }
    };
  }

  function scheduleCheckpoint() {
    if (finalizing) return;
    timer = setTimeout(() => {
      checkpoint = native.readPosition().then(positionMs => save('checkpoint', positionMs));
      void checkpoint.then(scheduleCheckpoint, () => { void finalize('failed'); });
    }, interval);
  }

  void client.disconnected.then(() => finalize('failed'));
  void native.finished.then(reason => finalize(reason === 'eof' ? 'eof' : 'failed'), () => finalize('failed'));
  scheduleCheckpoint();

  return {
    finished,
    readPosition: native.readPosition,
    readTracks: native.readTracks,
    savedResume: () => progress && (progress.watched ? 0 : progress.positionMs),
    readVideoInfo: native.readVideoInfo,
    setPaused: control(native.setPaused),
    seekTo: control(native.seekTo),
    setAudioTrack: control(native.setAudioTrack),
    setSubtitleTrack: control(native.setSubtitleTrack),
    setVolume: control(native.setVolume),
    setFullscreen: control(native.setFullscreen),
    stop: () => finalize('stopped'),
  };
}
