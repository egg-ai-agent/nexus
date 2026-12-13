import { Socket } from 'node:net';
import { receiveJsonFrames } from './json-frames.mjs';

export async function readLocalBootstrap() {
  const socket = new Socket({ fd: 3, readable: true, writable: true });
  let initialized = false;
  let stopping = false;
  let onShutdown: (() => void) | undefined;
  const requestShutdown = () => {
    if (stopping) return;
    stopping = true;
    onShutdown?.();
  };
  socket.on('error', () => socket.destroy());
  socket.once('end', requestShutdown);

  const bootstrap = await new Promise<unknown>((resolve, reject) => {
    const timeout = setTimeout(() => socket.destroy(), 4000);
    socket.once('close', () => {
      clearTimeout(timeout);
      if (!initialized) reject(new Error('Local library bootstrap was not received'));
      requestShutdown();
    });

    receiveJsonFrames(socket, 512_000, message => {
      if (!message || typeof message !== 'object' || !('type' in message)) {
        socket.destroy();
        return;
      }
      if (!initialized && message.type === 'bootstrap' && 'payload' in message) {
        initialized = true;
        clearTimeout(timeout);
        resolve(message.payload);
      } else if (initialized && message.type === 'shutdown') {
        requestShutdown();
      } else {
        socket.destroy();
      }
    });
  });

  return {
    bootstrap,
    start(shutdown: () => void) {
      onShutdown = shutdown;
      if (stopping) {
        shutdown();
        return false;
      }
      socket.write('{"type":"ready"}\n');
      return true;
    },
    close: () => socket.destroy(),
  };
}
