import { describe, expect, it } from 'vitest';
import fixtures from '../../../tests/fixtures/library.json';
import { librarySchema, playbackCommandSchema, scenarioSchema } from './index';

describe('LIB-02 / PLAY-01 mock boundary', () => {
  it('validates the original fixture manifest', () => {
    expect(librarySchema.parse(fixtures)).toHaveLength(6);
  });

  it('rejects duplicate IDs, orphan episodes, unbounded progress and unknown metadata', () => {
    expect(librarySchema.safeParse([fixtures[0], fixtures[0]]).success).toBe(false);
    expect(librarySchema.safeParse([fixtures[4]]).success).toBe(false);
    expect(librarySchema.safeParse([{ ...fixtures[0], progress: 99999 }]).success).toBe(false);
    expect(librarySchema.safeParse([{ ...fixtures[0], url: 'https://example.test' }]).success).toBe(false);
  });

  it('rejects invalid transport commands and real VPN status claims', () => {
    expect(playbackCommandSchema.safeParse({ type: 'seek', delta: Infinity }).success).toBe(false);
    expect(playbackCommandSchema.safeParse({ type: 'toggle', argument: '/etc/passwd' }).success).toBe(false);
    expect(scenarioSchema.safeParse('verified').success).toBe(false);
  });
});
