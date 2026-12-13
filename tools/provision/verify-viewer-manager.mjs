// Runs only in the dedicated, disposable Ubuntu Actions job. No production unit is installed.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readlink, rm, unlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { renderViewerUnit } from './viewer-unit.mts';

const uid = process.getuid?.();
if (process.env.GITHUB_ACTIONS !== 'true' || process.env.NEXUS_DISPOSABLE_VIEWER_CI !== '1'
  || process.platform !== 'linux' || process.arch !== 'x64' || !uid || !process.env.RUNNER_TEMP) {
  throw new Error('Viewer manager rehearsal requires the dedicated disposable Ubuntu CI job');
}

const runtime = `/run/user/${uid}`;
const exec = promisify(execFile);
async function systemctl(...args) {
  try {
    return (await exec('/usr/bin/systemctl', ['--user', ...args], {
      encoding: 'utf8', timeout: 6000, maxBuffer: 128 * 1024,
      env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', XDG_RUNTIME_DIR: runtime, DBUS_SESSION_BUS_ADDRESS: `unix:path=${runtime}/bus` },
    })).stdout.trimEnd();
  } catch {
    throw new Error(`Fixture systemctl ${args[0]} failed`);
  }
}

async function waitFor(description, check) {
  const end = Date.now() + 20_000;
  do {
    if (await check()) return;
    await delay(100);
  } while (Date.now() < end);
  throw new Error('Viewer manager rehearsal did not reach: ' + description);
}

const scratch = await mkdtemp(join(process.env.RUNNER_TEMP, 'nexus-viewer-ci-'));
const service = basename(scratch) + '.service';
const failingService = basename(scratch) + '-failure.service';
const session = basename(scratch) + '.target';
const failingSession = basename(scratch) + '-failure.target';
const unitFile = join(scratch, service);
const failingUnitFile = join(scratch, failingService);
const sessionFile = join(scratch, session);
const failingSessionFile = join(scratch, failingSession);
const manifest = join(scratch, 'fixture.json');
const evidence = join(scratch, 'events.log');
const runtimeUnits = join(runtime, 'systemd/user');
let linked = false;
let displaySet = false;
let checkpoint = 'user manager availability';

const state = (unit, property = 'ActiveState') => systemctl('show', unit, '--property=' + property, '--value');
const events = async () => (await readFile(evidence, 'utf8')).split('\n').filter(Boolean);
const configure = async mode => {
  await writeFile(manifest, JSON.stringify({ mode, evidence }));
  await writeFile(evidence, '');
};
const renderSession = viewer => [
  '[Unit]',
  'Description=Nexus synthetic graphical session',
  'BindsTo=graphical-session.target',
  `Wants=${viewer}`,
  'After=graphical-session-pre.target',
  '',
].join('\n');

try {
  await waitFor('private user service manager', async () => {
    try {
      await systemctl('show-environment');
      return true;
    } catch {
      return false;
    }
  });
  if (await state('graphical-session.target') !== 'inactive' || /(?:^|\n)DISPLAY=/.test(await systemctl('show-environment'))) {
    throw new Error('Viewer manager rehearsal requires a manager with no real graphical session');
  }
  checkpoint = 'runtime unit linking';
  await configure('graceful');
  const rendered = renderViewerUnit({
    node: process.execPath,
    supervisor: fileURLToPath(new URL('../../tests/fixtures/viewer-manager-supervisor.mjs', import.meta.url)),
    manifest,
  });
  await writeFile(unitFile, rendered);
  await writeFile(failingUnitFile, rendered);
  await writeFile(sessionFile, renderSession(service));
  await writeFile(failingSessionFile, renderSession(failingService));
  linked = true;
  await systemctl('link', '--runtime', unitFile, failingUnitFile, sessionFile, failingSessionFile);
  await systemctl('daemon-reload');

  checkpoint = 'DISPLAY condition';
  await systemctl('start', session);
  if (await state(service, 'ConditionResult') !== 'no' || (await events()).length) {
    throw new Error('Viewer did not honor the missing DISPLAY condition');
  }
  await systemctl('stop', session);
  await waitFor('the first graphical session to stop', async () => await state('graphical-session.target') === 'inactive');

  checkpoint = 'session activation';
  await systemctl('set-environment', 'DISPLAY=:88');
  displaySet = true;
  await systemctl('start', session);
  await waitFor('viewer startup with DISPLAY', async () => (await events()).includes('bootstrapped'));
  if (await state(service) !== 'active') throw new Error('Viewer is not active in the graphical session');

  checkpoint = 'session-bound graceful shutdown';
  await systemctl('stop', session);
  await waitFor('graceful child flush and service stop', async () =>
    (await events()).includes('flushed') && await state(service) === 'inactive');
  if (await state(service, 'MainPID') !== '0' || await state(service, 'Result') !== 'success') {
    throw new Error('Viewer did not stop cleanly with the session');
  }
  await waitFor('the graphical session target to stop', async () => await state('graphical-session.target') === 'inactive');

  checkpoint = 'bounded restarts';
  // Use a fresh unit instance to avoid inherited counters or reliance on
  // reset-failed for a successful unit the manager may already have unloaded.
  await configure('fail');
  await systemctl('start', failingSession);
  const starts = async () => (await events()).filter(event => event === 'started').length;
  await waitFor('terminal failure after three starts', async () =>
    await starts() === 3 && await state(failingService, 'SubState') === 'failed');
  // A manager may retain the last process's exit-code result. Verify the
  // actual refusal and lack of another process launch, not a result label.
  const refused = await systemctl('start', failingService).then(() => false, () => true);
  await delay(3500); // One full configured restart interval.
  if (!refused || await starts() !== 3 || await state(failingService) !== 'failed') {
    throw new Error('Viewer did not honor its three-start rate limit');
  }
  console.log('Viewer user manager: DISPLAY guard, graphical session stop, graceful child flush and restart limit passed.');
} catch (error) {
  const explanation = error instanceof Error && /^(Viewer|Fixture systemctl) /.test(error.message) ? `: ${error.message}` : '';
  console.error(`::error::Viewer user-manager rehearsal failed during ${checkpoint}${explanation}`);
  if (checkpoint === 'bounded restarts') {
    const details = await systemctl('show', failingService, '--property=ActiveState,SubState,Result,NRestarts,ConditionResult').catch(() => '');
    const starts = (await events().catch(() => [])).filter(event => event === 'started').length;
    console.error(`::error::Startup attempts: ${starts}; ${details.replaceAll('\n', '; ').replaceAll('%', '%%')}`);
  }
  // Show only named fixture unit status (never the whole manager environment).
  for (const unit of [service, session, failingService, 'graphical-session.target']) {
    const details = await systemctl('show', unit, '--property=ActiveState,SubState,Result,MainPID,ConditionResult,NRestarts').catch(() => '');
    if (details) console.error(unit, details);
  }
  throw error;
} finally {
  if (linked) {
    await systemctl('stop', session, failingSession, service, failingService).catch(() => {});
    await systemctl('reset-failed', failingService).catch(() => {});
    for (const [name, file] of [[service, unitFile], [session, sessionFile], [failingService, failingUnitFile], [failingSession, failingSessionFile]]) {
      const link = join(runtimeUnits, name);
      if (await readlink(link).catch(() => '') === file) await unlink(link);
    }
    await systemctl('daemon-reload').catch(() => {});
  }
  if (displaySet) await systemctl('unset-environment', 'DISPLAY').catch(() => {});
  await rm(scratch, { recursive: true, force: true });
}
