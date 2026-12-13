import { describe, expect, it } from 'vitest';
import { actionForKey, nextFocus } from './index';
import type { FocusBox } from './index';

const box = (id: string, left: number, top: number): FocusBox =>
  ({ id, left, top, right: left + 90, bottom: top + 50 });

describe('UI-01 / UI-02 / REM-01 directional focus', () => {
  const a = box('a', 0, 0);
  const b = box('b', 100, 0);
  const c = box('c', 0, 60);
  const d = box('d', 100, 60);
  const layout = [a, b, c, d];

  it('moves in all four directions and does not wrap horizontally', () => {
    expect(nextFocus(a, layout, 'right')).toBe('b');
    expect(nextFocus(b, layout, 'left')).toBe('a');
    expect(nextFocus(b, layout, 'down')).toBe('d');
    expect(nextFocus(c, layout, 'up')).toBe('a');
    expect(nextFocus(a, layout, 'left')).toBeUndefined();
    expect(nextFocus(b, layout, 'right')).toBeUndefined();
  });

  it('uses the closest column for uneven shelves and prefers alignment', () => {
    expect(nextFocus(b, [a, c], 'down')).toBe('c');
    expect(nextFocus(a, [box('far', 0, 200), box('diagonal', 110, 55)], 'down')).toBe('far');
  });

  it('maps keyboard/HID equivalents without an assumed receiver', () => {
    expect(actionForKey('Enter')).toBe('select');
    expect(actionForKey('BrowserBack')).toBe('back');
    expect(actionForKey('MediaPlayPause')).toBe('playPause');
    expect(actionForKey('F12')).toBeUndefined();
  });
});
