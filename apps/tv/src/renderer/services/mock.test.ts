import { beforeAll, describe, expect, it } from 'vitest';
import type { Playable } from '@nexus/contracts';
import { bufferReady, commandPlayer, mockLibrary, playbackBlock, startPlayer, tick } from './mock';

let local: Playable;
let restricted: Playable;
let missing: Playable;
beforeAll(async () => {
  const catalog = await mockLibrary.browse('normal', new AbortController().signal);
  local = catalog.find((item): item is Playable => item.kind !== 'series' && item.source === 'local')!;
  restricted = catalog.find((item): item is Playable => item.kind !== 'series' && item.source === 'restricted')!;
  missing = catalog.find((item): item is Playable => item.kind !== 'series' && item.source === 'missing')!;
});

describe('UI-03 / PLAY-01 / VPN-03 mock recovery', () => {
  it('keeps local media available offline and blocks missing/restricted sources', () => {
    expect(playbackBlock(local, 'offline')).toBeUndefined();
    expect(playbackBlock(restricted, 'offline')).toMatch(/offline/);
    expect(playbackBlock(restricted, 'vpn-degraded')).toMatch(/blocked/);
    expect(playbackBlock(restricted, 'vpn-ready')).toBeUndefined();
    expect(playbackBlock(missing, 'vpn-ready')).toMatch(/No playable source/);
  });

  it('distinguishes an empty library from a failed or cancelled request', async () => {
    const signal = new AbortController().signal;
    await expect(mockLibrary.browse('empty', signal)).resolves.toEqual([]);
    await expect(mockLibrary.browse('error', signal)).rejects.toThrow(/unavailable/);
    const controller = new AbortController();
    const pending = mockLibrary.browse('normal', controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('buffers, pauses, bounds position, completes, and cannot revive a stopped session', () => {
    const initial = startPlayer(local, local.duration - 1);
    expect(tick(initial)).toBe(initial);
    const playing = bufferReady(initial);
    expect(tick(playing).phase).toBe('complete');
    const paused = commandPlayer(playing, { type: 'toggle' });
    expect(tick(paused)).toBe(paused);
    const stopped = commandPlayer(paused, { type: 'stop' });
    expect(commandPlayer(stopped, { type: 'toggle' })).toBe(stopped);
    expect(commandPlayer(startPlayer(local, 1), { type: 'seek', delta: -10 }).position).toBe(0);
  });
});
