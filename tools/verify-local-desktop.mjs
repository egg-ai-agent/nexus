// Exercise the real Electron sandbox, bootstrap, IPC and renderer against an mpv protocol double.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = mkdtempSync(join(tmpdir(), 'nexus-local-desktop-'));
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
try {
  const runtime = process.argv[2];
  const node = runtime ? join(runtime, 'bin/node') : process.execPath;
  const fixture = fileURLToPath(new URL('../tests/fixtures/fake-mpv.mjs', import.meta.url));
  const supervisor = runtime
    ? join(runtime, 'dist/native-smoke/tools/local-tv.mjs')
    : fileURLToPath(new URL('../dist/native-smoke/tools/local-tv.mjs', import.meta.url));
  const executable = join(root, 'fake-mpv');
  const stateDirectory = join(root, 'state');
  const manifest = join(root, 'library.json');
  mkdirSync(stateDirectory, { mode: 0o700 });
  writeFileSync(executable, '#!/bin/sh\nexec ' + quote(node) + ' ' + quote(fixture) + ' "$@"\n', { mode: 0o700 });
  writeFileSync(join(root, 'normal.mp4'), 'protocol stub, not playable media');
  writeFileSync(manifest, JSON.stringify({
    stateDirectory,
    library: {
      executable,
      roots: { fixture: root },
      items: [{ id: 'test-fixture', title: 'Approved clip', root: 'fixture', file: 'normal.mp4', durationMs: 12_000 }],
    },
  }));
  const result = spawnSync(node, [supervisor, manifest, '--verify'], { stdio: 'inherit', timeout: 25_000 });
  if (result.error) console.error('Local desktop smoke did not finish');
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(root, { recursive: true, force: true });
}
