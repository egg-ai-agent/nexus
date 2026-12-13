import type { Duplex } from 'node:stream';
import { z } from 'zod';

const responseSchema = z.object({
  request_id: z.number().int(),
  error: z.string(),
  data: z.unknown().optional(),
});
const eventSchema = z.object({ event: z.string(), reason: z.string().optional() });
const decoder = new TextDecoder('utf-8', { fatal: true });
type Event = z.infer<typeof eventSchema>;
type Pending = {
  resolve: (data: unknown) => void;
  reject: (reason: Error) => void;
  timer: NodeJS.Timeout;
};

export function connectMpv(stream: Duplex, onEvent: (event: Event) => void) {
  const awaiting = new Map<number, Pending>();
  let nextId = 1;
  let buffer = Buffer.alloc(0);

  stream.on('error', () => stream.destroy());
  stream.once('close', () => {
    for (const pending of awaiting.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Native player disconnected'));
    }
    awaiting.clear();
  });

  stream.on('data', (chunk: Buffer) => {
    let offset = 0;
    // A single response may be split across reads; cap before concatenating.
    while (offset < chunk.length && !stream.destroyed) {
      const delimiter = chunk.indexOf(10, offset);
      const end = delimiter === -1 ? chunk.length : delimiter;
      if (buffer.length + end - offset > 16_384) {
        stream.destroy();
        return;
      }
      const bytes = chunk.subarray(offset, end);
      if (delimiter === -1) {
        buffer = Buffer.concat([buffer, bytes]);
        return;
      }

      let message: unknown;
      try {
        message = JSON.parse(decoder.decode(buffer.length ? Buffer.concat([buffer, bytes]) : bytes));
      } catch {
        stream.destroy();
        return;
      }
      buffer = Buffer.alloc(0);
      offset = delimiter + 1;

      const response = responseSchema.safeParse(message);
      if (response.success) {
        const { request_id, error, data } = response.data;
        const pending = awaiting.get(request_id);
        if (!pending) continue;
        awaiting.delete(request_id);
        clearTimeout(pending.timer);
        if (error === 'success') pending.resolve(data);
        else pending.reject(new Error('Native player rejected the command'));
        continue;
      }

      const event = eventSchema.safeParse(message);
      if (event.success) onEvent(event.data);
    }
  });

  return (command: readonly (string | number | boolean)[]) => new Promise<unknown>((resolve, reject) => {
    if (stream.destroyed || !stream.writable || awaiting.size >= 8) {
      reject(new Error('Native player is unavailable'));
      return;
    }
    const requestId = nextId++;
    const timer = setTimeout(() => {
      awaiting.delete(requestId);
      reject(new Error('Native player command timed out'));
      stream.destroy();
    }, 5000);
    awaiting.set(requestId, { resolve, reject, timer });
    if (!stream.write(JSON.stringify({ command, request_id: requestId }) + '\n')) stream.destroy();
  });
}
