import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openProgressStore } from '../persistence/progress';
import { createPlaybackCoordinator } from './session';

const mediaId = 'feature';
const durationMs = 100_000;
let store: ReturnType<typeof openProgressStore>;
let coordinator: ReturnType<typeof createPlaybackCoordinator>;

beforeEach(() => {
  store = openProgressStore(':memory:');
  store.registerMedia({ mediaId, durationMs });
  coordinator = createPlaybackCoordinator(store);
});

afterEach(() => store.close());

describe('PLAY-01 / PLAY-02 / BOOT-02 Core playback ownership', () => {
  it('reserves one lease for a registered title and resumes an unfinished title', () => {
    expect(() => coordinator.start('unregistered')).toThrow(/not registered/);
    store.saveProgress({ mediaId, positionMs: 12_000 });
    const lease = coordinator.start(mediaId);
    expect(lease).toMatchObject({ mediaId, resumeMs: 12_000, durationMs });
    expect(() => coordinator.start(mediaId)).toThrow(/already active/);
    expect(Object.isFrozen(lease)).toBe(true);
  });

  it('ignores duplicate and delayed samples but saves a newer backwards seek', () => {
    const { sessionId } = coordinator.start(mediaId);
    const send = (sequence: number, positionMs: number) =>
      coordinator.report({ sessionId, sequence, positionMs, kind: 'checkpoint' });
    expect(send(3, 50_000)).toMatchObject({ status: 'saved' });
    expect(send(3, 60_000)).toEqual({ status: 'ignored', reason: 'out-of-order' });
    expect(send(2, 70_000)).toEqual({ status: 'ignored', reason: 'out-of-order' });
    expect(store.readProgress(mediaId)?.positionMs).toBe(50_000);
    expect(send(4, 25_000)).toMatchObject({ status: 'saved' });
    expect(store.readProgress(mediaId)?.positionMs).toBe(25_000);
  });

  it('saves the final position before releasing ownership and rejects reports from the old player', () => {
    const { sessionId } = coordinator.start(mediaId);
    const terminal = { sessionId, sequence: 1, positionMs: 25_000, kind: 'stop' };
    expect(coordinator.report(terminal)).toMatchObject({ status: 'saved' });
    const replacement = coordinator.start(mediaId);
    expect(replacement.resumeMs).toBe(25_000);
    expect(coordinator.report(terminal)).toEqual({ status: 'ignored', reason: 'inactive-session' });
    expect(coordinator.abandon(sessionId)).toBe(false);
    expect(store.readProgress(mediaId)?.positionMs).toBe(25_000);
  });

  it('keeps the lease and sequence available for retry after a failed final write', () => {
    const { sessionId } = coordinator.start(mediaId);
    const terminal = { sessionId, sequence: 1, positionMs: 20_000, kind: 'stop' };
    const save = vi.spyOn(store, 'saveProgress').mockImplementationOnce(() => { throw new Error('Storage unavailable'); });
    expect(() => coordinator.report(terminal)).toThrow(/Storage unavailable/);
    expect(() => coordinator.start(mediaId)).toThrow(/already active/);
    expect(coordinator.report(terminal)).toMatchObject({ status: 'saved' });
    expect(save).toHaveBeenCalledTimes(2);
    expect(coordinator.start(mediaId).resumeMs).toBe(20_000);
  });

  it('retains only the last durable checkpoint after a crash or Core restart', () => {
    const { sessionId } = coordinator.start(mediaId);
    coordinator.report({ sessionId, sequence: 1, positionMs: 15_000, kind: 'checkpoint' });
    expect(coordinator.abandon(sessionId)).toBe(true);
    const replacement = coordinator.start(mediaId);
    expect(replacement.resumeMs).toBe(15_000);
    const restarted = createPlaybackCoordinator(store);
    expect(restarted.report({ sessionId: replacement.sessionId, sequence: 2, positionMs: 90_000, kind: 'stop' }))
      .toEqual({ status: 'ignored', reason: 'inactive-session' });
    expect(restarted.start(mediaId).resumeMs).toBe(15_000);
  });

  it('rejects injected media IDs and invalid positions and starts finished media from zero', () => {
    const { sessionId } = coordinator.start(mediaId);
    const report = { sessionId, sequence: 1, positionMs: durationMs, kind: 'stop' };
    expect(() => coordinator.report({ ...report, mediaId: 'different-title' })).toThrow();
    expect(() => coordinator.report({ ...report, positionMs: durationMs + 1 })).toThrow(/exceeds/);
    expect(coordinator.report(report)).toMatchObject({ status: 'saved', progress: { watched: true } });
    expect(coordinator.start(mediaId).resumeMs).toBe(0);
  });
});
