import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openLocalMpv } from './mpv.mjs';

const fixture = fileURLToPath(new URL('../../../../tests/fixtures/fake-mpv.mjs', import.meta.url));
let directory: string;
let child: ChildProcess | undefined;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'nexus-mpv-test-'));
});

afterEach(async () => {
  if (child?.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  child = undefined;
  await rm(directory, { recursive: true, force: true });
});

const launch = vi.fn((_executable: string, args: string[]) => {
  child = spawn(process.execPath, [fixture, ...args], { stdio: ['ignore', 'ignore', 'ignore', 'pipe'] });
  return child;
});

async function player(mode: string, resumeMs = 0) {
  const mediaPath = join(directory, `${mode}.mp4`);
  await writeFile(mediaPath, 'protocol test placeholder, not a media file');
  return openLocalMpv({ executable: '/trusted/mpv', mediaPath, resumeMs }, launch);
}

describe('PLAY-01 / PLAY-02 native player adapter', () => {
  it('starts paused over an inherited fd, resumes in seconds, and stops cleanly', async () => {
    const native = await player('normal', 2345);
    try {
      expect(launch).toHaveBeenLastCalledWith('/trusted/mpv', expect.arrayContaining([
        '--input-ipc-client=fd://3', '--config=no', '--pause=yes', '--start=2.345',
      ]));
      expect(launch.mock.lastCall?.[1].some(arg => arg.startsWith('--input-ipc-server'))).toBe(false);
      expect(await native.readPosition()).toBe(2345);
      await native.setPaused(false);
      await native.seekTo(7123);
      expect(await native.readPosition()).toBe(7123);
      await native.setAudioTrack(2);
      await native.setSubtitleTrack('no');
      await expect(native.seekTo(-1)).rejects.toThrow();
      await expect(native.setPaused('false')).rejects.toThrow();
    } finally {
      await Promise.all([native.stop(), native.stop()]);
    }
    expect(await native.finished).toBe('stopped');
  });

  it('routes out-of-order replies by request ID', async () => {
    const native = await player('reverse-replies');
    try {
      await expect(Promise.all([native.readPosition(), native.seekTo(6500)])).resolves.toEqual([6500, undefined]);
    } finally {
      await native.stop();
    }
  });

  it('distinguishes EOF from stop and failed media initialization', async () => {
    const native = await player('eof');
    await native.setPaused(false);
    expect(await native.finished).toBe('eof');
    await expect(player('load-error')).rejects.toThrow(/ended before loading/);
    expect(child?.exitCode).toBe(0);
  });

  it('does not pass through native diagnostic text from a rejected command', async () => {
    const native = await player('reject-command');
    try {
      await expect(native.setPaused(false)).rejects.toThrow('Native player rejected the command');
      expect(await native.readPosition()).toBe(0);
    } finally {
      await native.stop();
    }
  });

  it('retires the player when a frame exceeds the IPC limit', async () => {
    const native = await player('oversized');
    await expect(native.readPosition()).rejects.toThrow(/disconnected/);
    expect(await native.finished).toBe('failed');
  });

  it('reaps an owned child that ignores the IPC close and SIGTERM', async () => {
    const native = await player('stubborn');
    await native.stop();
    expect(await native.finished).toBe('stopped');
    expect(child?.signalCode).toBe('SIGKILL');
  });

  it('rejects URLs, relative paths and unapproved containers before spawning', async () => {
    const unapproved = join(directory, 'playlist.m3u');
    await writeFile(unapproved, '#EXTM3U');
    const denied = vi.fn(launch);
    for (const mediaPath of ['https://example.test/video.mp4', 'relative.mp4', unapproved]) {
      await expect(openLocalMpv({ executable: '/trusted/mpv', mediaPath }, denied)).rejects.toThrow();
    }
    expect(denied).not.toHaveBeenCalled();
  });

  it('fails cleanly when mpv is not installed at the configured path', async () => {
    const mediaPath = join(directory, 'known.mp4');
    await writeFile(mediaPath, '');
    await expect(openLocalMpv({ executable: join(directory, 'missing-mpv'), mediaPath }))
      .rejects.toThrow(/Native player/);
  });
});
