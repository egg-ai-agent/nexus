import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

const applicationId = 0x4e585553; // NXUS
const identitySchema = z.object({ application_id: z.number().int() });
const versionSchema = z.object({ user_version: z.number().int().nonnegative() });

const migrations = [
  `
    CREATE TABLE media (
      id TEXT PRIMARY KEY,
      duration_ms INTEGER NOT NULL CHECK (duration_ms > 0)
    ) STRICT;

    CREATE TABLE playback_progress (
      media_id TEXT PRIMARY KEY REFERENCES media(id) ON DELETE CASCADE,
      position_ms INTEGER NOT NULL CHECK (position_ms >= 0),
      watched INTEGER NOT NULL CHECK (watched IN (0, 1)),
      updated_at_ms INTEGER NOT NULL CHECK (updated_at_ms >= 0)
    ) STRICT;
  `,
];

function readIdentity(database: DatabaseSync) {
  return {
    identity: identitySchema.parse(database.prepare('PRAGMA application_id').get()).application_id,
    version: versionSchema.parse(database.prepare('PRAGMA user_version').get()).user_version,
  };
}

export function checkExistingSchema(database: DatabaseSync) {
  const { identity, version } = readIdentity(database);
  if (identity !== applicationId || version === 0 || version > migrations.length) {
    throw new Error('Unsupported Nexus database schema');
  }
  return version;
}

export function migrate(database: DatabaseSync): void {
  database.exec('BEGIN IMMEDIATE');
  try {
    const { identity, version } = readIdentity(database);

    if (identity !== applicationId) {
      const schemaEntry = database.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get();
      if (identity !== 0 || version !== 0 || schemaEntry) throw new Error('Not a Nexus database');
      database.exec(`PRAGMA application_id = ${applicationId}`);
    }
    if (version > migrations.length) throw new Error('Nexus database schema is newer than this application');

    for (const [index, sql] of migrations.entries()) {
      if (index < version) continue;
      database.exec(sql);
      database.exec(`PRAGMA user_version = ${index + 1}`);
    }
    database.exec('COMMIT');
  } catch (error) {
    // SQLite can automatically end a transaction on some I/O errors.
    if (database.isTransaction) database.exec('ROLLBACK');
    throw error;
  }
}
