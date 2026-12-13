export type Direction = 'left' | 'right' | 'up' | 'down';
export type Action = Direction | 'select' | 'back' | 'playPause' | 'stop' | 'seekBack' | 'seekForward' | 'louder' | 'quieter' | 'mute';
export type FocusBox = { id: string; left: number; right: number; top: number; bottom: number };

const bindings = new Map<string, Action>([
  ['ArrowLeft', 'left'], ['ArrowRight', 'right'], ['ArrowUp', 'up'], ['ArrowDown', 'down'],
  ['Enter', 'select'], ['Escape', 'back'], ['BrowserBack', 'back'],
  ['MediaPlayPause', 'playPause'], ['MediaStop', 'stop'],
  ['MediaRewind', 'seekBack'], ['MediaFastForward', 'seekForward'],
  ['AudioVolumeUp', 'louder'], ['AudioVolumeDown', 'quieter'], ['AudioVolumeMute', 'mute'],
]);

export function actionForKey(key: string): Action | undefined {
  return bindings.get(key);
}

export function isDirection(action: Action): action is Direction {
  return action === 'left' || action === 'right' || action === 'up' || action === 'down';
}

export function nextFocus(current: FocusBox, candidates: readonly FocusBox[], direction: Direction): string | undefined {
  const horizontal = direction === 'left' || direction === 'right';
  const forward = direction === 'right' || direction === 'down';
  const primary = (box: FocusBox) => horizontal ? [box.left, box.right] as const : [box.top, box.bottom] as const;
  const cross = (box: FocusBox) => horizontal ? [box.top, box.bottom] as const : [box.left, box.right] as const;
  const center = ([start, end]: readonly [number, number]) => (start + end) / 2;
  const [crossStart, crossEnd] = cross(current);
  const origin = center(primary(current));
  let best: { id: string; aligned: boolean; score: number } | undefined;

  for (const candidate of candidates) {
    const distance = (center(primary(candidate)) - origin) * (forward ? 1 : -1);
    if (candidate.id === current.id || distance <= 1) continue;
    const [start, end] = cross(candidate);
    const aligned = start < crossEnd && end > crossStart;
    if (horizontal && !aligned) continue;
    const offset = center(cross(candidate)) - center(cross(current));
    const score = Math.hypot(distance, 2 * offset);
    if (!best || (aligned && !best.aligned) || (aligned === best.aligned && score < best.score)) {
      best = { id: candidate.id, aligned, score };
    }
  }

  return best?.id;
}
