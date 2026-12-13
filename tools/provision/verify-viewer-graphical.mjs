// Run the extracted viewer package under a real Ubuntu user manager and an isolated Xvfb display.
import { mkdir, mkdtemp, readFile, readlink, rm, unlink, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { exec, renderRehearsalTarget, requireViewerCi, userManager, waitFor } from './viewer-manager-ci.mjs';
import { renderViewerUnit } from './viewer-unit.mts';

const { runtime, scratchParent } = requireViewerCi();
const packaged = process.argv[2];
const { DISPLAY, XAUTHORITY } = process.env;
if (process.argv.length !== 3 || !packaged || !isAbsolute(packaged)
  || !/^:\d+(?:\.\d+)?$/.test(DISPLAY ?? '') || !XAUTHORITY || !isAbsolute(XAUTHORITY)) {
  throw new Error('Supply the absolute extracted viewer root under xvfb-run on the disposable runner');
}

const systemctl = userManager(runtime, 20_000);
const node = join(packaged, 'bin/node');
const supervisor = join(packaged, 'dist/native-smoke/tools/local-tv.mjs');
const scratch = await mkdtemp(join(scratchParent, 'nexus-graphical-ci-'));
const service = basename(scratch) + '.service';
const target = basename(scratch) + '.target';
const unitFiles = [service, target].map(name => join(scratch, name));
const trace = join(scratch, 'play-starts');
const stateDirectory = join(scratch, 'state');
const manifest = join(scratch, 'fixture.json');
const executable = join(scratch, 'mpv-double');
const id = 'graphical-rehearsal';
const inspect = property => systemctl('show', service, '--property=' + property, '--value');
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
let linked = false;
let environmentSet = false;
let checkpoint = 'user manager availability';

async function xdotool(...args) {
  return (await exec('/usr/bin/xdotool', args, {
    encoding: 'utf8', timeout: 5000, maxBuffer: 8192,
    env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', DISPLAY, XAUTHORITY },
  })).stdout.trim();
}

async function windowInService() {
  const windows = await xdotool('search', '--onlyvisible', '--name', '^Nexus TV').catch(() => '');
  for (const window of windows.split('\n').filter(id => /^\d+$/.test(id))) {
    const pid = await xdotool('getwindowpid', window).catch(() => '');
    const cgroup = /^\d+$/.test(pid) ? await readFile(`/proc/${pid}/cgroup`, 'utf8').catch(() => '') : '';
    if (cgroup.split('\n').some(line => line.endsWith('/' + service))) return { window, pid };
  }
}

async function play(window, index) {
  return waitFor('keyboard playback in the packaged viewer', async () => {
    const starts = (await readFile(trace, 'utf8')).trim().split('\n');
    const start = starts[index]?.match(/^(\d+) ([\d.]+)$/);
    if (start) return { player: start[1], offsetMs: Math.round(Number(start[2]) * 1000) };
    await xdotool('windowfocus', window, 'key', 'Return');
  });
}

function position() {
  const database = new DatabaseSync(join(stateDirectory, 'local-library.sqlite'), { readOnly: true, timeout: 1000 });
  try {
    return database.prepare('SELECT position_ms FROM playback_progress WHERE media_id = ?').get(id)?.position_ms;
  } finally {
    database.close();
  }
}

try {
  await waitFor('private user service manager', () => systemctl('show-environment').then(() => true, () => false));
  if (await systemctl('show', 'graphical-session.target', '--property=ActiveState', '--value') !== 'inactive'
    || /(?:^|\n)(?:DISPLAY|XAUTHORITY)=/.test(await systemctl('show-environment'))) {
    throw new Error('A fresh user manager without an existing graphical session is required');
  }
  checkpoint = 'runtime fixture setup';
  const fixture = fileURLToPath(new URL('../../tests/fixtures/fake-mpv.mjs', import.meta.url));
  await mkdir(stateDirectory, { mode: 0o700 });
  await writeFile(trace, '', { mode: 0o600 });
  await writeFile(executable, [
    '#!/bin/sh',
    'for arg do',
    '  case "$arg" in',
    '    --start=*) printf \'%s %s\\n\' "$$" "${arg#--start=}" >> ' + quote(trace) + ';;',
    '  esac',
    'done',
    `exec ${quote(node)} ${quote(fixture)} "$@"`,
    '',
  ].join('\n'), { mode: 0o700 });
  await writeFile(join(scratch, 'smoke.mp4'), 'protocol fixture; not playable media');
  await writeFile(manifest, JSON.stringify({
    stateDirectory, library: {
      executable, roots: { fixture: scratch },
      items: [{ id, title: 'Graphical rehearsal fixture', root: 'fixture', file: 'smoke.mp4', durationMs: 60_000 }],
    },
  }), { mode: 0o600 });
  await writeFile(unitFiles[0], renderViewerUnit({ node, supervisor, manifest }));
  await writeFile(unitFiles[1], renderRehearsalTarget(service));
  linked = true;
  await systemctl('link', '--runtime', ...unitFiles);
  await systemctl('daemon-reload');
  environmentSet = true;
  await systemctl('set-environment', `DISPLAY=${DISPLAY}`, `XAUTHORITY=${XAUTHORITY}`);

  checkpoint = 'window startup and keyboard playback';
  await systemctl('start', target);
  const first = await waitFor('visible first viewer window', windowInService);
  const { player, offsetMs } = await play(first.window, 0);
  if (offsetMs !== 0) throw new Error('Fresh playback unexpectedly resumed');
  await delay(500);
  if (position() !== undefined) throw new Error('Playback checkpoint was already present before session shutdown');

  checkpoint = 'session stop and final checkpoint';
  await systemctl('stop', target);
  await waitFor('inactive service and closed viewer window', async () =>
    await inspect('MainPID') === '0' && !await windowInService());
  if (await inspect('Result') !== 'success') throw new Error('The viewer unit did not stop cleanly');
  await waitFor('reaped playback child', async () => !await readFile(`/proc/${player}/stat`, 'utf8').catch(() => ''));
  const saved = position();
  if (!Number.isSafeInteger(saved) || saved <= 0) throw new Error('Session stop did not save a final playback checkpoint');

  checkpoint = 'automatic viewer recovery after a supervisor crash';
  await systemctl('start', target);
  const beforeCrash = await waitFor('visible restarted viewer window', windowInService);
  const supervisorPid = await inspect('MainPID');
  await systemctl('kill', '--kill-whom=main', '--signal=SIGKILL', service);
  const recovered = await waitFor('new viewer instance after supervisor termination', async () => {
    const currentPid = await inspect('MainPID');
    const visible = await windowInService();
    if (currentPid !== '0' && currentPid !== supervisorPid && visible && visible.pid !== beforeCrash.pid) return visible;
  }, 35_000);
  if (await inspect('NRestarts') !== '1') throw new Error('The viewer did not recover via one automatic restart');

  checkpoint = 'resume after recovery';
  const resumed = await play(recovered.window, 1);
  if (resumed.offsetMs !== saved) throw new Error('The recovered viewer did not pass the saved position to its playback child');
  await systemctl('stop', target);
  console.log('Packaged viewer: Xvfb window, keyboard playback, final SQLite checkpoint, crash restart and exact resume passed.');
} catch (error) {
  console.error(`::error::Packaged graphical viewer rehearsal failed during ${checkpoint}`);
  const detail = await systemctl('show', service, '--property=ActiveState,SubState,Result,MainPID,NRestarts').catch(() => '');
  if (detail) console.error(detail);
  throw error;
} finally {
  if (linked) {
    await systemctl('stop', target, service).catch(() => {});
    await systemctl('reset-failed', service).catch(() => {});
    for (const file of unitFiles) {
      const link = join(runtime, 'systemd/user', basename(file));
      if (await readlink(link).catch(() => '') === file) await unlink(link);
    }
    await systemctl('daemon-reload').catch(() => {});
  }
  if (environmentSet) await systemctl('unset-environment', 'DISPLAY', 'XAUTHORITY').catch(() => {});
  await rm(scratch, { recursive: true, force: true });
}
