import { z } from 'zod';

const id = z.string().regex(/^[a-z0-9-]{1,64}$/);
const seconds = z.number().int().nonnegative();
const metadata = z.object({
  id,
  title: z.string().min(1),
  synopsis: z.string().min(1),
  artwork: z.enum(['north', 'city', 'desert', 'coast']),
  genre: z.string().min(1),
  year: z.number().int(),
}).strict();

const playable = metadata.extend({
  duration: seconds.positive(),
  quality: z.literal('1080p SDR'),
  source: z.enum(['local', 'restricted', 'missing']),
  progress: seconds.default(0),
});

const mediaSchema = z.discriminatedUnion('kind', [
  playable.extend({ kind: z.literal('movie') }),
  playable.extend({ kind: z.literal('episode'), seriesId: id, season: seconds.positive(), number: seconds.positive() }),
  metadata.extend({ kind: z.literal('series') }),
]);

export const librarySchema = z.array(mediaSchema).superRefine((items, context) => {
  const ids = new Set<string>();
  const seriesIds = new Set(items.filter(item => item.kind === 'series').map(item => item.id));
  items.forEach((item, index) => {
    if (ids.has(item.id)) context.addIssue({ code: 'custom', path: [index, 'id'], message: 'Duplicate media ID' });
    ids.add(item.id);
    if (item.kind === 'episode' && !seriesIds.has(item.seriesId)) {
      context.addIssue({ code: 'custom', path: [index, 'seriesId'], message: 'Series does not exist' });
    }
    if (item.kind !== 'series' && item.progress > item.duration) {
      context.addIssue({ code: 'custom', path: [index, 'progress'], message: 'Progress exceeds duration' });
    }
  });
});

export const scenarioSchema = z.enum(['normal', 'offline', 'empty', 'error', 'vpn-ready', 'vpn-connecting', 'vpn-degraded', 'vpn-blocked']);
export type Scenario = z.infer<typeof scenarioSchema>;
export type Media = z.infer<typeof mediaSchema>;
export type Playable = Exclude<Media, { kind: 'series' }>;

export const playbackCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('toggle') }).strict(),
  z.object({ type: z.literal('seek'), delta: z.number().int().min(-30).max(30) }).strict(),
  z.object({ type: z.literal('stop') }).strict(),
  z.object({ type: z.literal('volume'), delta: z.union([z.literal(-10), z.literal(10)]) }).strict(),
  z.object({ type: z.literal('mute') }).strict(),
  z.object({ type: z.literal('subtitles') }).strict(),
  z.object({ type: z.literal('audio') }).strict(),
]);
export type PlaybackCommand = z.infer<typeof playbackCommandSchema>;
