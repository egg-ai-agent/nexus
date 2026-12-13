import { createConnection } from 'node:net';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { receiveJsonFrames } from './json-frames.mjs';

const mediaId = z.string().regex(/^[a-z0-9-]{1,64}$/);
const timeMs = z.number().int().min(0).max(7 * 24 * 60 * 60 * 1000);
const configuration = z.object({
  path: z.string().refine(isAbsolute),
  token: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();
const authenticated = z.object({ ok: z.literal(true), version: z.literal(1) });
const response = z.object({ id: z.number().int(), ok: z.boolean(), value: z.unknown().optional() });
const lease = z.object({
  sessionId: z.uuid(),
  mediaId,
  resumeMs: timeMs,
  durationMs: timeMs.min(1),
}).refine(value => value.resumeMs <= value.durationMs);
const saved = z.object({
  status: z.literal('saved'),
  progress: z.object({ positionMs: timeMs, watched: z.boolean() }),
});

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};

export async function openCorePlayerClient(input: unknown) {
  const parsed = configuration.safeParse(input);
  if (!parsed.success) throw new Error('Invalid Core connection configuration');
  const { path, token } = parsed.data;
  const socket = createConnection({ path });
  let waiting: Pending | undefined;
  let nextId = 1;

  socket.on('error', () => socket.destroy());
  const disconnected = new Promise<void>(resolve => {
    socket.once('close', () => {
      if (waiting) {
        clearTimeout(waiting.timer);
        waiting.reject(new Error('Core player connection closed'));
        waiting = undefined;
      }
      resolve();
    });
  });
  receiveJsonFrames(socket, 4096, value => {
    if (!waiting) {
      socket.destroy();
      return;
    }
    const pending = waiting;
    waiting = undefined;
    clearTimeout(pending.timer);
    pending.resolve(value);
  });

  function exchange(message: object) {
    return new Promise<unknown>((resolve, reject) => {
      if (socket.destroyed || waiting) {
        reject(new Error('Core player connection is unavailable'));
        return;
      }
      const timer = setTimeout(() => socket.destroy(), 5000);
      waiting = { resolve, reject, timer };
      if (!socket.write(JSON.stringify(message) + '\n')) socket.destroy();
    });
  }

  async function request(command: object) {
    const id = nextId++;
    const result = response.safeParse(await exchange({ id, command }));
    if (!result.success || result.data.id !== id) {
      socket.destroy();
      throw new Error('Invalid reply from Core player bridge');
    }
    if (!result.data.ok) throw new Error('Core rejected the playback operation');
    return result.data.value;
  }

  try {
    if (!authenticated.safeParse(await exchange({ version: 1, token })).success) {
      throw new Error('Core player authentication failed');
    }
  } catch (error) {
    socket.destroy();
    throw error;
  }

  return {
    disconnected,
    close() {
      socket.destroy();
      return disconnected;
    },
    async start(id: string) {
      const result = lease.safeParse(await request({ operation: 'start', mediaId: mediaId.parse(id) }));
      if (!result.success || result.data.mediaId !== id) {
        socket.destroy();
        throw new Error('Invalid playback lease from Core');
      }
      return result.data;
    },
    async report(report: { sessionId: string; sequence: number; positionMs: number; kind: 'checkpoint' | 'stop' }) {
      const result = saved.safeParse(await request({ operation: 'report', report }));
      if (!result.success) {
        throw new Error('Core did not save playback progress');
      }
      return result.data.progress;
    },
  };
}
