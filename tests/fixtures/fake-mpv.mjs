// A protocol test double, not a media decoder. The same inherited fd is used as mpv.
import { Socket } from 'node:net';
import { createInterface } from 'node:readline';
import { basename } from 'node:path';

const ipc = new Socket({ fd: 3, readable: true, writable: true });
const start = process.argv.find(argument => argument.startsWith('--start='));
let position = Number(start?.slice('--start='.length) ?? 0);
let mode;
let waiting;
let playingSince;
const currentPosition = () => playingSince === undefined ? position : position + (Date.now() - playingSince) / 1000;
const send = message => ipc.write(JSON.stringify(message) + '\n');
const reply = (request_id, data) => send({ request_id, error: 'success', data });

ipc.on('error', () => ipc.destroy());
ipc.on('end', () => ipc.end());

for await (const line of createInterface({ input: ipc })) {
  const { command: [operation, parameter, argument], request_id } = JSON.parse(line);
  switch (operation) {
    case 'loadfile': {
      mode = basename(parameter, '.mp4');
      reply(request_id);
      if (mode === 'load-error') send({ event: 'end-file', reason: 'error' });
      else {
        ipc.write('{"event":"file-');
        ipc.write('loaded"}\n');
      }
      if (mode === 'stubborn') {
        process.on('SIGTERM', () => {});
        setInterval(() => {}, 1000);
      }
      break;
    }
    case 'get_property':
      if (parameter === 'video-format') reply(request_id, 'h264');
      else if (parameter === 'video-params') reply(request_id, { w: mode === 'wrong-video' ? 1280 : 1920, h: 1080 });
      else if (mode === 'oversized') ipc.write('x'.repeat(16_385));
      else if (mode === 'reverse-replies') waiting = request_id;
      else reply(request_id, currentPosition());
      break;
    case 'seek':
      if (argument !== 'absolute+exact') throw new Error('Unexpected seek flags');
      position = parameter;
      reply(request_id);
      if (waiting !== undefined) { reply(waiting, position); waiting = undefined; }
      break;
    case 'set_property':
      if (!['pause', 'aid', 'sid'].includes(parameter)) throw new Error('Unexpected property');
      if (['smoke', 'wrong-video'].includes(mode) && parameter === 'pause') {
        position = currentPosition();
        playingSince = argument ? undefined : Date.now();
      }
      if (mode === 'reject-command') send({ request_id, error: 'private player details' });
      else reply(request_id);
      if (parameter === 'pause' && argument === false && mode === 'eof') send({ event: 'end-file', reason: 'eof' });
      break;
    default: throw new Error('Unexpected command');
  }
}
