import { z } from 'zod';

export const mediaIdSchema = z.string().regex(/^[a-z0-9-]{1,64}$/);
export const milliseconds = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const durationMsSchema = milliseconds.min(1).max(7 * 24 * 60 * 60 * 1000);
