// A test double for the desktop running under the real Node supervisor and systemd.
import { spawn } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { Duplex } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { superviseDesktop } from '../../dist/native-smoke/tools/desktop-supervisor.mjs';

const { mode, evidence } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
appendFileSync(evidence, 'started\n');
if (mode === 'fail') process.exit(1);

const fixture = fileURLToPath(new URL('./fake-desktop-supervisor.mjs', import.meta.url));
const child = spawn(process.execPath, [fixture, 'graceful'], { stdio: ['ignore', 'pipe', 'inherit', 'pipe'] });
const channel = child.stdio[3];
if (!(channel instanceof Duplex)) throw new Error('Rehearsal child has no descriptor');
child.stdout.on('data', chunk => appendFileSync(evidence, chunk));

const cancellation = new AbortController();
process.once('SIGTERM', () => cancellation.abort());
process.exitCode = await superviseDesktop(child, channel, { rehearsal: true }, { signal: cancellation.signal });
