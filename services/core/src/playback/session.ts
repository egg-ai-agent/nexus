import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { mediaIdSchema, milliseconds } from '../media.js';
import type { openProgressStore, Progress } from '../persistence/progress.js';

type ProgressStore = Pick<ReturnType<typeof openProgressStore>, 'readDuration' | 'readProgress' | 'saveProgress'>;

type Lease = Readonly<{
  sessionId: string;
  mediaId: string;
  durationMs: number;
  resumeMs: number;
}>;

type Result =
  | { status: 'saved'; progress: Progress }
  | { status: 'ignored'; reason: 'inactive-session' | 'out-of-order' };

export const sessionIdSchema = z.uuid();
export const reportSchema = z.object({
  sessionId: sessionIdSchema,
  sequence: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  positionMs: milliseconds,
  kind: z.enum(['checkpoint', 'stop']),
}).strict();

export function createPlaybackCoordinator(store: ProgressStore) {
  let active: { lease: Lease; lastSequence: number } | undefined;

  return {
    start(input: unknown): Lease {
      const mediaId = mediaIdSchema.parse(input);
      if (active) throw new Error('Playback session is already active');
      const durationMs = store.readDuration(mediaId);
      if (durationMs === undefined) throw new Error('Media is not registered');

      const saved = store.readProgress(mediaId);
      const lease = Object.freeze({
        sessionId: randomUUID(),
        mediaId,
        durationMs,
        resumeMs: saved && !saved.watched ? saved.positionMs : 0,
      });
      active = { lease, lastSequence: 0 };
      return lease;
    },

    report(input: unknown): Result {
      const { sessionId, sequence, positionMs, kind } = reportSchema.parse(input);
      if (active?.lease.sessionId !== sessionId) return { status: 'ignored', reason: 'inactive-session' };
      if (sequence <= active.lastSequence) return { status: 'ignored', reason: 'out-of-order' };
      const progress = store.saveProgress({ mediaId: active.lease.mediaId, positionMs });
      if (kind === 'stop') active = undefined;
      else active.lastSequence = sequence;
      return { status: 'saved', progress };
    },

    abandon(input: unknown): boolean {
      const sessionId = sessionIdSchema.parse(input);
      if (!active || active.lease.sessionId !== sessionId) return false;
      active = undefined;
      return true;
    },
  };
}
