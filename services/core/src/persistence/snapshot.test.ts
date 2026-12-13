import { lstat, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openProgressStore } from './progress';
import { snapshotNexusState } from './snapshot';

const mediaId = 'rollback-fixture';
let directory: string;
let live: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'nexus-backup-test-'));
  live = join(directory, 'live.sqlite');
});

afterEach(() => rm(directory, { recursive: true, force: true }));

describe('UPD-01 / BOOT-02 state snapshots', () => {
  it('includes committed WAL state and restores a fresh independent database', async () => {
    const original = openProgressStore(live);
    try {
      original.registerMedia({ mediaId, durationMs: 10_000 });
      original.saveProgress({ mediaId, positionMs: 2000 });
      expect((await lstat(live + '-wal')).size).toBeGreaterThan(0);

      const archive = join(directory, 'backup.sqlite');
      await expect(snapshotNexusState(live, archive)).resolves.toEqual({
        status: 'snapshot-ready', schemaVersion: 1, replacedExistingState: false,
      });
      expect((await lstat(archive)).mode & 0o777).toBe(0o600);
      expect(await readdir(directory)).not.toContain('backup.sqlite-wal');

      original.saveProgress({ mediaId, positionMs: 7000 });
      const destination = join(directory, 'recovered.sqlite');
      await snapshotNexusState(archive, destination);
      const recovered = openProgressStore(destination);
      try {
        expect(recovered.readProgress(mediaId)?.positionMs).toBe(2000);
        expect(original.readProgress(mediaId)?.positionMs).toBe(7000);
      } finally {
        recovered.close();
      }
    } finally {
      original.close();
    }
  });

  it('will not replace an existing destination or reuse a path with journal sidecars', async () => {
    openProgressStore(live).close();
    const destination = join(directory, 'target.sqlite');
    await writeFile(destination, 'untouched');
    await expect(snapshotNexusState(live, destination)).rejects.toThrow(/already exists/);
    expect(await readFile(destination, 'utf8')).toBe('untouched');
    await writeFile(join(directory, 'fresh.sqlite-wal'), 'stale');
    await expect(snapshotNexusState(live, join(directory, 'fresh.sqlite'))).rejects.toThrow(/sidecar already exists/);
  });

  it('rejects non-Nexus and unsupported schema versions without publishing a file', async () => {
    const foreign = new DatabaseSync(live);
    foreign.exec('CREATE TABLE unrelated (text TEXT)');
    foreign.close();
    const destination = join(directory, 'target.sqlite');
    await expect(snapshotNexusState(live, destination)).rejects.toThrow(/Unsupported Nexus/);
    await rm(live);
    openProgressStore(live).close();
    const future = new DatabaseSync(live);
    future.exec('PRAGMA user_version = 99');
    future.close();
    await expect(snapshotNexusState(live, destination)).rejects.toThrow(/Unsupported Nexus/);
    expect(await readdir(directory)).not.toContain('target.sqlite');
    expect((await readdir(directory)).some(entry => entry.startsWith('.snapshot-'))).toBe(false);
  });

  it('rejects symlink sources and publishes at most one concurrent snapshot', async () => {
    openProgressStore(live).close();
    const alias = join(directory, 'alias.sqlite');
    await symlink(live, alias);
    const destination = join(directory, 'target.sqlite');
    await expect(snapshotNexusState(alias, destination)).rejects.toThrow(/regular file/);
    const outcomes = await Promise.allSettled([snapshotNexusState(live, destination), snapshotNexusState(live, destination)]);
    expect(outcomes.filter(outcome => outcome.status === 'fulfilled')).toHaveLength(1);
    openProgressStore(destination).close();
  });
});
