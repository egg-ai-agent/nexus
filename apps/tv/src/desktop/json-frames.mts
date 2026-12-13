import type { Duplex } from 'node:stream';

export function receiveJsonFrames(stream: Duplex, byteLimit: number, receive: (message: unknown) => void) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buffer = Buffer.alloc(0);

  stream.on('data', (chunk: Buffer) => {
    let offset = 0;
    while (offset < chunk.length && !stream.destroyed) {
      const delimiter = chunk.indexOf(10, offset);
      const end = delimiter === -1 ? chunk.length : delimiter;
      if (buffer.length + end - offset > byteLimit) {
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
      receive(message);
    }
  });
}
