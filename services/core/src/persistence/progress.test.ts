import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { openProgressStore } from './progress';

const fixture = { mediaId: 'original-fixture', durationMs: 100_000 };
let directory: string | undefined;

function databasePath(): string {
  directory = mkdtempSync(join(tmpdir(), 'nexus-progress-'));
  return join(directory, 'core.sqlite');
}

afterEach(() => {
  if (directory) {
    rmSync(directory, { recursive: true, force: true });
    directory = undefined;
  }
});

describe('PLAY-02 / BOOT-02 Core progress persistence', () => {
  it('migrates a fresh database and keeps saved state on reopen', () => {
    const file = databasePath();
    const store = openProgressStore(file);
    try {
      store.registerMedia(fixture);
      expect(store.readProgress(fixture.mediaId)).toBeUndefined();
      const progress = store.saveProgress({ mediaId: fixture.mediaId, positionMs: 23_000 });
      expect(progress).toMatchObject({ positionMs: 23_000, durationMs: fixture.durationMs, watched: false });
      expect(progress.updatedAtMs).toBeGreaterThan(0);
    } finally {
      store.close();
    }

    const reopened = openProgressStore(file);
    try {
      reopened.registerMedia(fixture);
      expect(reopened.readProgress(fixture.mediaId)).toMatchObject({ positionMs: 23_000, watched: false });
    } finally {
      reopened.close();
    }
  });

  it('applies the configured threshold at the exact boundary and preserves watched when replayed', () => {
    const store = openProgressStore(':memory:', 90);
    try {
      store.registerMedia(fixture);
      const save = (positionMs: number) => store.saveProgress({ mediaId: fixture.mediaId, positionMs });
      expect(save(89_999).watched).toBe(false);
      expect(save(90_000).watched).toBe(true);
      expect(save(0)).toMatchObject({ positionMs: 0, watched: true });
      expect(store.readProgress(fixture.mediaId)).toMatchObject({ watched: true });
    } finally {
      store.close();
    }
  });

  it('rejects invalid input without changing existing progress', () => {
    expect(() => openProgressStore(':memory:', 101)).toThrow();
    const store = openProgressStore(':memory:');
    try {
      store.registerMedia(fixture);
      store.saveProgress({ mediaId: fixture.mediaId, positionMs: 42 });
      expect(() => store.registerMedia({ ...fixture, durationMs: 1 })).toThrow(/duration does not match/);
      expect(() => store.saveProgress({ mediaId: 'unknown', positionMs: 0 })).toThrow(/not registered/);
      expect(() => store.saveProgress({ mediaId: fixture.mediaId, positionMs: fixture.durationMs + 1 })).toThrow(/exceeds/);
      expect(() => store.saveProgress({ mediaId: fixture.mediaId, positionMs: -1 })).toThrow();
      expect(() => store.registerMedia({ ...fixture, mediaId: '../fixture' })).toThrow();
      expect(store.readProgress(fixture.mediaId)).toMatchObject({ positionMs: 42, watched: false });
    } finally {
      store.close();
    }
  });

  it('refuses an unrelated database without modifying its schema', () => {
    const file = databasePath();
    const unrelated = new DatabaseSync(file);
    try {
      unrelated.exec('CREATE TABLE unrelated (id INTEGER)');
      expect(() => openProgressStore(file)).toThrow(/Not a Nexus database/);
      expect(unrelated.prepare('SELECT name FROM sqlite_schema').all()).toEqual([{ name: 'unrelated' }]);
      expect(unrelated.prepare('PRAGMA application_id').get()).toEqual({ application_id: 0 });
    } finally {
      unrelated.close();
    }
  });

  it('refuses a newer Nexus database without downgrading it', () => {
    const file = databasePath();
    openProgressStore(file).close();
    const future = new DatabaseSync(file);
    try {
      future.exec('PRAGMA user_version = 99');
      expect(() => openProgressStore(file)).toThrow(/newer than this application/);
      expect(future.prepare('PRAGMA user_version').get()).toEqual({ user_version: 99 });
    } finally {
      future.close();
    }
  });

  it('rolls back partial DDL and leaves the schema version unchanged on a migration error', () => {
    const file = databasePath();
    openProgressStore(file).close();
    const interrupted = new DatabaseSync(file);
    try {
      interrupted.exec('DROP TABLE media; PRAGMA user_version = 0');
      expect(() => openProgressStore(file)).toThrow(/already exists/);
      expect(interrupted.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all())
        .toEqual([{ name: 'playback_progress' }]);
      expect(interrupted.prepare('PRAGMA user_version').get()).toEqual({ user_version: 0 });
    } finally {
      interrupted.close();
    }
  });
});
