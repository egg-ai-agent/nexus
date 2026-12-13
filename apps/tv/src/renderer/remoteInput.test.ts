import { describe, expect, it } from 'vitest';
import { actionForRemoteKey, assignRemoteKey, isPlainKey } from './remoteInput';

describe('remote keyboard aliases', () => {
  it('adds a navigation alias without removing default navigation or transport keys', () => {
    const result = assignRemoteKey({}, 'select', 'F13');
    expect(result).toEqual({ bindings: { select: 'F13' } });
    if (!('bindings' in result)) throw new Error('Expected a valid fixture alias');
    expect(actionForRemoteKey('F13', result.bindings)).toBe('select');
    expect(actionForRemoteKey('Enter', result.bindings)).toBe('select');
    expect(actionForRemoteKey('Escape', result.bindings)).toBe('back');
    expect(actionForRemoteKey('ArrowUp', result.bindings)).toBe('up');
    expect(actionForRemoteKey('MediaPlayPause', result.bindings)).toBe('playPause');
    expect(actionForRemoteKey('F13', {})).toBeUndefined();
  });

  it('does not consume typed Search characters, browser shortcuts or default actions', () => {
    for (const key of ['q', '1', ' ', 'Backspace', 'F5', 'Tab', 'Enter', 'Escape', 'ArrowUp']) {
      expect(assignRemoteKey({}, 'select', key)).toHaveProperty('error');
    }
  });

  it('rejects conflicts and replaces only the selected alias', () => {
    const bindings = { up: 'F13', back: 'F14' };
    expect(assignRemoteKey(bindings, 'up', 'F14')).toHaveProperty('error');
    expect(assignRemoteKey(bindings, 'up', 'F15')).toEqual({ bindings: { up: 'F15', back: 'F14' } });
    expect(bindings.up).toBe('F13');
  });

  it('ignores already handled input, composition and system chords', () => {
    const event = { defaultPrevented: false, isComposing: false, ctrlKey: false, altKey: false, metaKey: false };
    expect(isPlainKey(event)).toBe(true);
    for (const flag of Object.keys(event)) expect(isPlainKey({ ...event, [flag]: true })).toBe(false);
  });
});
