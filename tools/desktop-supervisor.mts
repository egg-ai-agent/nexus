import type { ChildProcess } from 'node:child_process';
import type { Duplex } from 'node:stream';
import { receiveJsonFrames } from '../apps/tv/src/desktop/json-frames.mjs';

const defaults = { startupMs: 15_000, shutdownMs: 7000, signalMs: 1500 };

export function superviseDesktop(
  desktop: ChildProcess,
  channel: Duplex,
  bootstrap: unknown,
  { signal, limits = defaults }: { signal: AbortSignal; limits?: typeof defaults },
): Promise<number> {
  return new Promise(resolve => {
    let ready = false;
    let stopping = false;
    let failed = false;
    let settled = false;
    let grace: NodeJS.Timeout | undefined;

    const startup = setTimeout(() => requestStop(true), limits.startupMs);

    function finish(code: number) {
      if (settled) return;
      settled = true;
      clearTimeout(startup);
      clearTimeout(grace);
      signal.removeEventListener('abort', abort);
      channel.destroy();
      resolve(code);
    }

    function terminate() {
      failed = true;
      desktop.kill('SIGTERM');
      grace = setTimeout(() => {
        desktop.kill('SIGKILL');
        grace = setTimeout(() => finish(1), limits.signalMs);
      }, limits.signalMs);
    }

    function requestStop(error: boolean) {
      if (settled) return;
      failed ||= error;
      if (stopping) return;
      stopping = true;
      clearTimeout(startup);
      // Keep Core open while Electron closes its player and saves progress.
      if (!channel.destroyed && channel.writable) channel.write('{"type":"shutdown"}\n');
      grace = setTimeout(terminate, limits.shutdownMs);
    }

    function abort() {
      requestStop(false);
    }

    desktop.once('close', code => finish(failed || (!ready && !signal.aborted) ? 1 : (code ?? 1)));
    desktop.on('error', () => requestStop(true));
    channel.on('error', () => {
      channel.destroy();
      requestStop(true);
    });
    channel.once('close', () => requestStop(!ready && !signal.aborted));
    receiveJsonFrames(channel, 256, message => {
      if (ready || !message || typeof message !== 'object'
        || !('type' in message) || message.type !== 'ready' || Object.keys(message).length !== 1) {
        requestStop(true);
        return;
      }
      ready = true;
      clearTimeout(startup);
    });

    signal.addEventListener('abort', abort, { once: true });
    channel.write(JSON.stringify({ type: 'bootstrap', payload: bootstrap }) + '\n');
    if (signal.aborted) abort();
  });
}
