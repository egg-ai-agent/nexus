import { Socket } from 'node:net';
import { createInterface } from 'node:readline';

const mode = process.argv[2];
if (mode === 'early-exit') process.exit(0);
const pipe = new Socket({ fd: 3, readable: true, writable: true });
if (mode === 'hang') process.on('SIGTERM', () => {});
for await (const line of createInterface({ input: pipe })) {
  const frame = JSON.parse(line);
  if (frame.type === 'bootstrap') {
    if (mode === 'invalid') pipe.write('{"type":"ready","extra":true}\n');
    else if (mode !== 'no-ready') pipe.write('{"type":"ready"}\n');
    process.stdout.write('bootstrapped\n');
  } else if (frame.type === 'shutdown' && mode !== 'hang') {
    process.stdout.write('flushed\n', () => process.exit(0));
  }
}
