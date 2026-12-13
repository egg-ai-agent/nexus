import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { durationMsSchema, mediaIdSchema, milliseconds } from '../media.js';
import { migrate } from './migrations.js';

const durationMs = durationMsSchema;
const mediaSchema = z.object({ mediaId: mediaIdSchema, durationMs }).strict();
const updateSchema = z.object({ mediaId: mediaIdSchema, positionMs: milliseconds }).strict();
const progressSchema = z.object({
  mediaId: mediaIdSchema,
  positionMs: milliseconds,
  durationMs,
  watched: z.union([z.literal(0), z.literal(1)]).transform(value => value === 1),
  updatedAtMs: milliseconds,
});

export type Progress = z.output<typeof progressSchema>;

/** Open from trusted Core configuration, never from a viewer request. */
export function openProgressStore(path: string, watchedThresholdPercent = 95) {
  const threshold = z.number().int().min(1).max(100).parse(watchedThresholdPercent);
  const database = new DatabaseSync(path, {
    allowExtension: false,
    enableForeignKeyConstraints: true,
    timeout: 1500,
  });

  try {
    migrate(database);
    database.exec('PRAGMA journal_mode = WAL');
    const register = database.prepare(`
      INSERT INTO media (id, duration_ms) VALUES (?, ?)
      ON CONFLICT (id) DO NOTHING
    `);
    const getMedia = database.prepare('SELECT id AS mediaId, duration_ms AS durationMs FROM media WHERE id = ?');
    const getProgress = database.prepare(`
      SELECT p.media_id AS mediaId, p.position_ms AS positionMs, m.duration_ms AS durationMs,
             p.watched, p.updated_at_ms AS updatedAtMs
      FROM playback_progress p JOIN media m ON m.id = p.media_id
      WHERE p.media_id = ?
    `);
    const upsert = database.prepare(`
      INSERT INTO playback_progress (media_id, position_ms, watched, updated_at_ms)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (media_id) DO UPDATE SET
        position_ms = excluded.position_ms,
        watched = max(playback_progress.watched, excluded.watched),
        updated_at_ms = excluded.updated_at_ms
      RETURNING watched
    `);
    const watchedRow = progressSchema.pick({ watched: true });

    return {
      registerMedia(input: unknown): void {
        const media = mediaSchema.parse(input);
        const result = register.run(media.mediaId, media.durationMs);
        if (result.changes !== 0) return;

        const existing = mediaSchema.parse(getMedia.get(media.mediaId));
        if (existing.durationMs !== media.durationMs) throw new Error('Registered media duration does not match');
      },
      readDuration(id: unknown): number | undefined {
        const result = getMedia.get(mediaIdSchema.parse(id));
        return result === undefined ? undefined : mediaSchema.parse(result).durationMs;
      },
      readProgress(id: unknown): Progress | undefined {
        const result = getProgress.get(mediaIdSchema.parse(id));
        return result === undefined ? undefined : progressSchema.parse(result);
      },
      saveProgress(input: unknown): Progress {
        const { mediaId, positionMs } = updateSchema.parse(input);
        const row = getMedia.get(mediaId);
        if (!row) throw new Error('Media is not registered');
        const { durationMs } = mediaSchema.parse(row);
        if (positionMs > durationMs) throw new RangeError('Position exceeds media duration');

        const completed = positionMs >= Math.ceil(durationMs * threshold / 100);
        const updatedAtMs = Date.now();
        const { watched } = watchedRow.parse(upsert.get(mediaId, positionMs, completed ? 1 : 0, updatedAtMs));
        return { mediaId, positionMs, durationMs, watched, updatedAtMs };
      },
      close(): void {
        database.close();
      },
    };
  } catch (error) {
    database.close();
    throw error;
  }
}
