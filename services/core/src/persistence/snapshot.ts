import { constants } from 'node:fs';
import { chmod, link, lstat, mkdtemp, open, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { checkExistingSchema } from './migrations.js';

function assertIntegrity(database: DatabaseSync) {
  const integrity = database.prepare('PRAGMA integrity_check(1)').get();
  if (integrity?.integrity_check !== 'ok' || database.prepare('PRAGMA foreign_key_check').get()) {
    throw new Error('Nexus database integrity check failed');
  }
}

async function assertUnused(path: string) {
  try {
    await lstat(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error('Snapshot destination or SQLite sidecar already exists');
}

async function sync(path: string, directory = false) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | (directory ? constants.O_DIRECTORY : 0));
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Use only with trusted Core paths. Also restores an archived copy into a new, unused path. */
export async function snapshotNexusState(source: string, destination: string) {
  if (!(await lstat(source)).isFile()) throw new Error('Snapshot source must be a regular file');
  const parent = dirname(destination);
  const metadata = await lstat(parent);
  if (!metadata.isDirectory() || metadata.uid !== process.getuid?.() || (metadata.mode & 0o077) !== 0) {
    throw new Error('Snapshot destination must be an owner-only directory');
  }

  const directory = await realpath(parent);
  const target = join(directory, basename(destination));
  const paths = [target, target + '-wal', target + '-shm', target + '-journal'];
  for (const path of paths) await assertUnused(path);

  const staging = await mkdtemp(join(directory, '.snapshot-'));
  try {
    const working = join(staging, 'state.sqlite');
    const original = new DatabaseSync(source, { readOnly: true, allowExtension: false, timeout: 1500 });
    let schemaVersion: number;
    try {
      original.exec('PRAGMA trusted_schema = OFF');
      schemaVersion = checkExistingSchema(original);
      // SQLite's online backup includes committed pages still held in WAL.
      await backup(original, working);
    } finally {
      original.close();
    }

    const copy = new DatabaseSync(working, { allowExtension: false, timeout: 1500 });
    try {
      copy.exec('PRAGMA trusted_schema = OFF');
      if (checkExistingSchema(copy) !== schemaVersion) throw new Error('Nexus database schema changed during snapshot');
      if (copy.prepare('PRAGMA journal_mode = DELETE').get()?.journal_mode !== 'delete') {
        throw new Error('Snapshot could not be made self-contained');
      }
      assertIntegrity(copy);
    } finally {
      copy.close();
    }

    await chmod(working, 0o600);
    await sync(working);
    for (const path of paths) await assertUnused(path);
    // Atomic publication, unlike rename-over-existing. Keep live state untouched.
    await link(working, target);
    await sync(directory, true);
    return { status: 'snapshot-ready', schemaVersion, replacedExistingState: false };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
