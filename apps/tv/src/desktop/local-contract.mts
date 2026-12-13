import { z } from 'zod';
import { itemId, libraryConfig } from './approved-library.mjs';

export const localBootstrap = z.object({
  library: libraryConfig,
  core: z.object({ path: z.string().min(1), token: z.string().regex(/^[0-9a-f]{64}$/) }).strict(),
  positions: z.record(itemId, z.number().int().nonnegative()),
}).strict();

const trackChoice = z.union([z.number().int().positive(), z.literal('no')]);
export const localCommand = z.discriminatedUnion('action', [
  z.object({ action: z.literal('play'), id: itemId }).strict(),
  z.object({ action: z.literal('stop') }).strict(),
  z.object({ action: z.literal('toggle') }).strict(),
  z.object({ action: z.literal('seek'), delta: z.union([z.literal(-10_000), z.literal(10_000)]) }).strict(),
  z.object({ action: z.literal('audio'), id: trackChoice }).strict(),
  z.object({ action: z.literal('subtitle'), id: trackChoice }).strict(),
  z.object({ action: z.literal('volume'), delta: z.union([z.literal(-10), z.literal(10)]) }).strict(),
  z.object({ action: z.literal('fullscreen') }).strict(),
]);

export type LocalCommand = z.output<typeof localCommand>;
export type Track = {
  id: number; type: 'audio' | 'sub'; title?: string | undefined; lang?: string | undefined; selected?: boolean | undefined;
};
export type LocalSnapshot = {
  items: { id: string; title: string; durationMs: number }[];
  positions: Record<string, number>;
  active: string | null;
  busy: boolean;
  paused: boolean;
  volume: number;
  fullscreen: boolean;
  error: string | null;
  tracks: Track[];
};
export type LocalApi = {
  snapshot(): Promise<LocalSnapshot>;
  command(input: LocalCommand): Promise<LocalSnapshot>;
};
