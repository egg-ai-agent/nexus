// Shared guard and commands for the disposable Actions user-manager rehearsals.
import { execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

export const exec = promisify(execFile);

export function requireViewerCi() {
  const uid = process.getuid?.();
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.NEXUS_DISPOSABLE_VIEWER_CI !== '1'
    || process.platform !== 'linux' || process.arch !== 'x64' || !uid || !process.env.RUNNER_TEMP) {
    throw new Error('Viewer manager rehearsal requires the dedicated disposable Ubuntu CI job');
  }
  return { runtime: `/run/user/${uid}`, scratchParent: process.env.RUNNER_TEMP };
}

export function userManager(runtime, timeout = 6000) {
  return async (...args) => {
    try {
      return (await exec('/usr/bin/systemctl', ['--user', ...args], {
        encoding: 'utf8', timeout, maxBuffer: 128 * 1024,
        env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', XDG_RUNTIME_DIR: runtime, DBUS_SESSION_BUS_ADDRESS: `unix:path=${runtime}/bus` },
      })).stdout.trimEnd();
    } catch {
      throw new Error(`Fixture systemctl ${args[0]} failed`);
    }
  };
}

export async function waitFor(description, check, timeout = 20_000) {
  const end = Date.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await delay(100);
  } while (Date.now() < end);
  throw new Error('Viewer manager rehearsal did not reach: ' + description);
}

export function renderRehearsalTarget(viewer) {
  return [
    '[Unit]',
    'Description=Nexus synthetic graphical session',
    'BindsTo=graphical-session.target',
    `Wants=${viewer}`,
    'After=graphical-session-pre.target',
    '',
  ].join('\n');
}
