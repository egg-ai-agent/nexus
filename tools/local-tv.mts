import { spawn } from 'node:child_process';
import { lstat, open, readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Duplex } from 'node:stream';
import { z } from 'zod';
import { libraryConfig, openApprovedLibrary } from '../apps/tv/src/desktop/approved-library.mjs';
import { openProgressStore } from '../services/core/src/persistence/progress.js';
import { openPlaybackBridge } from '../services/core/src/playback/bridge.js';
import { createPlaybackCoordinator } from '../services/core/src/playback/session.js';
import { superviseDesktop } from './desktop-supervisor.mjs';

async function run(configPath: string, verify: boolean) {
  const manifest = await open(configPath, 'r');
  const config = await (async () => {
    try {
      const info = await manifest.stat();
      if (!info.isFile() || info.size > 400_000) throw new Error('Invalid local manifest');
      return z.object({
        library: libraryConfig,
        stateDirectory: z.string().refine(isAbsolute),
      }).strict().parse(JSON.parse(await manifest.readFile('utf8')));
    } finally {
      await manifest.close();
    }
  })();
  const library = await openApprovedLibrary(config.library);
  const directory = await lstat(config.stateDirectory);
  if (!directory.isDirectory() || directory.uid !== process.getuid?.() || (directory.mode & 0o077) !== 0) {
    throw new Error('State directory must exist and be owner-only');
  }

  const store = openProgressStore(join(config.stateDirectory, 'local-library.sqlite'));
  try {
    const positions: Record<string, number> = {};
    for (const item of library.items) {
      store.registerMedia({ mediaId: item.id, durationMs: item.durationMs });
      const progress = store.readProgress(item.id);
      if (progress && !progress.watched) positions[item.id] = progress.positionMs;
    }
    const bridge = await openPlaybackBridge(createPlaybackCoordinator(store));
    try {
      const app = fileURLToPath(new URL('../../../apps/tv/', import.meta.url));
      // The npm shim spawns a second process and drops the private fd.
      // Resolve the installed package binary without triggering a download.
      const electronPackage = fileURLToPath(new URL('../../../node_modules/electron/', import.meta.url));
      const binary = (await readFile(join(electronPackage, 'path.txt'), 'utf8')).trim();
      const executable = join(electronPackage, 'dist', binary);
      const desktop = spawn(executable, [app, '--local-library', ...(verify ? ['--verify-local-library'] : [])], {
        stdio: ['ignore', 'inherit', 'inherit', 'pipe'],
        shell: false,
      });
      const handoff = desktop.stdio[3];
      if (!(handoff instanceof Duplex)) {
        desktop.on('error', () => {});
        desktop.kill();
        throw new Error('Desktop bootstrap channel is unavailable');
      }
      const cancellation = new AbortController();
      const shutdown = () => cancellation.abort();
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
      try {
        return await superviseDesktop(desktop, handoff, {
          library: config.library, positions, core: { path: bridge.path, token: bridge.token },
        }, { signal: cancellation.signal });
      } finally {
        process.off('SIGINT', shutdown);
        process.off('SIGTERM', shutdown);
      }
    } finally {
      await bridge.close();
    }
  } finally {
    store.close();
  }
}

if (import.meta.main) {
  try {
    const file = process.argv[2];
    const verify = process.argv[3] === '--verify';
    if (!file || process.argv.length !== (verify ? 4 : 3)) throw new Error('Specify one local library manifest');
    process.exitCode = await run(file, verify);
  } catch {
    console.error('Local TV could not start. Check the manifest, media roots, owner-only state directory and Electron installation.');
    process.exitCode = 1;
  }
}
