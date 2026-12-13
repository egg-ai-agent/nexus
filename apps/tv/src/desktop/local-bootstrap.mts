import { Socket } from 'node:net';

export async function readLocalBootstrap(): Promise<unknown> {
  const socket = new Socket({ fd: 3, readable: true, writable: false });
  const timeout = setTimeout(() => socket.destroy(new Error('Local library bootstrap timed out')), 4000);
  const parts: Buffer[] = [];
  let bytes = 0;
  try {
    for await (const chunk of socket) {
      const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += part.length;
      if (bytes > 512_000) throw new Error('Local library bootstrap exceeds the limit');
      parts.push(part);
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)));
  } finally {
    clearTimeout(timeout);
    socket.destroy();
  }
}
