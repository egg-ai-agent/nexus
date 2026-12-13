import { posix } from 'node:path';

function systemdPath(path: string) {
  if (!posix.isAbsolute(path) || path === '/' || path.length > 4096
    || [...path].some(character => character < ' ' || character === '\x7f')) {
    throw new Error('Viewer unit paths must be absolute and contain no control characters');
  }
  // ExecStart is parsed by systemd, not a shell. A colon disables environment
  // substitution; literal percent signs must still escape specifier expansion.
  return '"' + path.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%') + '"';
}

export function renderViewerUnit({ node, supervisor, manifest }: {
  node: string; supervisor: string; manifest: string;
}) {
  const command = [node, supervisor, manifest].map(systemdPath).join(' ');
  return [
    '[Unit]',
    'Description=Nexus TV local viewer',
    'PartOf=graphical-session.target',
    'After=graphical-session-pre.target',
    'ConditionEnvironment=DISPLAY',
    'StartLimitIntervalSec=60',
    'StartLimitBurst=3',
    '',
    '[Service]',
    'Type=exec',
    `ExecStart=:${command}`,
    'KillMode=mixed',
    'KillSignal=SIGTERM',
    'TimeoutStopSec=15s',
    'Restart=on-failure',
    'RestartSec=3s',
    'UMask=0077',
    'StandardOutput=journal',
    'StandardError=journal',
    '',
    '[Install]',
    'WantedBy=graphical-session.target',
    '',
  ].join('\n');
}

if (import.meta.main) {
  const [node, supervisor, manifest] = process.argv.slice(2);
  if (!node || !supervisor || !manifest || process.argv.length !== 5) {
    console.error('Usage: npm run render:viewer-unit -- <absolute node> <absolute local-tv.mjs> <absolute manifest>');
    process.exitCode = 1;
  } else {
    try {
      process.stdout.write(renderViewerUnit({ node, supervisor, manifest }));
    } catch {
      console.error('Cannot render viewer service: supply valid absolute paths without control characters.');
      process.exitCode = 1;
    }
  }
}
