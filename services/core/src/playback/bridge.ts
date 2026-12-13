import { randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import type { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { mediaIdSchema } from '../media.js';
import { reportSchema, sessionIdSchema } from './session.js';
import type { createPlaybackCoordinator } from './session.js';

type Coordinator = ReturnType<typeof createPlaybackCoordinator>;

const frameLimit = 4096;
const frameDeadlineMs = 3000;
const decoder = new TextDecoder('utf-8', { fatal: true });
const authSchema = z.object({
  version: z.literal(1),
  token: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();
const operationSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('start'), mediaId: mediaIdSchema }).strict(),
  z.object({ operation: z.literal('report'), report: reportSchema }).strict(),
  z.object({ operation: z.literal('abandon'), sessionId: sessionIdSchema }).strict(),
]);
const requestSchema = z.object({
  id: z.number().int().nonnegative(),
  command: operationSchema,
}).strict();

export async function openPlaybackBridge(coordinator: Coordinator) {
  const secret = randomBytes(32);
  const temporaryRoot = tmpdir();
  // Some launchers set a long TMPDIR; keep the full Unix socket path within
  // Darwin's sun_path limit without giving up the private random directory.
  const parent = Buffer.byteLength(join(temporaryRoot, 'nexus-player-XXXXXX', 'ipc')) <= 103
    ? temporaryRoot
    : '/tmp';
  const directory = await mkdtemp(join(parent, 'nexus-player-'));
  const path = join(directory, 'ipc');
  const connections = new Set<Socket>();
  let owner: Socket | undefined;

  const server = createServer(socket => {
    connections.add(socket);
    let leaseId: string | undefined;
    let pending = Buffer.alloc(0);
    let deadline: NodeJS.Timeout | undefined = setTimeout(() => socket.destroy(), frameDeadlineMs);

    function send(reply: object) {
      if (!socket.write(JSON.stringify(reply) + '\n')) socket.destroy();
    }

    function refuse(error: 'UNAUTHORIZED' | 'BRIDGE_BUSY') {
      socket.pause();
      socket.end(JSON.stringify({ ok: false, error }) + '\n', () => socket.destroy());
      return false;
    }

    function handle(message: unknown) {
      if (owner !== socket) {
        const authentication = authSchema.safeParse(message);
        if (!authentication.success || !timingSafeEqual(secret, Buffer.from(authentication.data.token, 'hex'))) {
          return refuse('UNAUTHORIZED');
        }
        if (owner) {
          return refuse('BRIDGE_BUSY');
        }
        owner = socket;
        send({ ok: true, version: 1 });
        return true;
      }

      const request = requestSchema.safeParse(message);
      if (!request.success) {
        send({ ok: false, error: 'INVALID_REQUEST' });
        return true;
      }

      const { id, command } = request.data;
      try {
        switch (command.operation) {
          case 'start': {
            if (leaseId) {
              send({ id, ok: false, error: 'SESSION_ACTIVE' });
              break;
            }
            const lease = coordinator.start(command.mediaId);
            leaseId = lease.sessionId;
            send({ id, ok: true, value: lease });
            break;
          }
          case 'report': {
            if (command.report.sessionId !== leaseId) {
              send({ id, ok: false, error: 'NOT_SESSION_OWNER' });
              break;
            }
            const result = coordinator.report(command.report);
            if (result.status === 'saved' && command.report.kind === 'stop') leaseId = undefined;
            send({ id, ok: true, value: result });
            break;
          }
          case 'abandon': {
            if (command.sessionId !== leaseId) {
              send({ id, ok: false, error: 'NOT_SESSION_OWNER' });
              break;
            }
            coordinator.abandon(command.sessionId);
            leaseId = undefined;
            send({ id, ok: true });
            break;
          }
        }
      } catch (error) {
        send({ id, ok: false, error: error instanceof RangeError ? 'INVALID_POSITION' : 'REQUEST_FAILED' });
      }
      return true;
    }

    socket.on('data', (chunk: Buffer) => {
      let offset = 0;
      while (offset < chunk.length && !socket.destroyed) {
        const newline = chunk.indexOf(10, offset);
        const frameEnd = newline === -1 ? chunk.length : newline;
        if (pending.length + frameEnd - offset > frameLimit) {
          socket.destroy();
          return;
        }

        const part = chunk.subarray(offset, frameEnd);
        if (newline === -1) {
          pending = Buffer.concat([pending, part]);
          deadline ??= setTimeout(() => socket.destroy(), frameDeadlineMs);
          return;
        }

        clearTimeout(deadline);
        deadline = undefined;
        const frame = pending.length ? Buffer.concat([pending, part]) : part;
        pending = Buffer.alloc(0);
        let message: unknown;
        try {
          message = JSON.parse(decoder.decode(frame));
        } catch {
          socket.destroy();
          return;
        }
        if (!handle(message)) return;
        offset = newline + 1;
      }
    });
    socket.on('error', () => socket.destroy());
    socket.once('close', () => {
      clearTimeout(deadline);
      connections.delete(socket);
      if (owner === socket) {
        if (leaseId) coordinator.abandon(leaseId);
        owner = undefined;
      }
    });
  });
  server.maxConnections = 4;

  try {
    const listening = once(server, 'listening');
    server.listen({ path, backlog: 4 });
    await listening;
  } catch (error) {
    await rmdir(directory);
    throw error;
  }

  let closing: Promise<void> | undefined;
  return {
    path,
    token: secret.toString('hex'),
    close() {
      closing ??= new Promise<void>((resolve, reject) => {
        for (const socket of connections) socket.destroy();
        server.close(error => {
          if (error) reject(error);
          else rmdir(directory).then(resolve, reject);
        });
      });
      return closing;
    },
  };
}
