import { actionForKey } from '@nexus/input';
import type { Action } from '@nexus/input';

export const remoteActions = [
  ['up', 'Up'], ['down', 'Down'], ['left', 'Left'], ['right', 'Right'],
  ['select', 'Select'], ['back', 'Back'],
] as const;

export type RemoteAction = (typeof remoteActions)[number][0];
export type RemoteBindings = Readonly<Partial<Record<RemoteAction, string>>>;
type Input = Pick<KeyboardEvent, 'defaultPrevented' | 'isComposing' | 'ctrlKey' | 'altKey' | 'metaKey'>;

export function isPlainKey(event: Input) {
  return !event.defaultPrevented && !event.isComposing && !event.ctrlKey && !event.altKey && !event.metaKey;
}

// Keep common system shortcuts, default controls, and printable Search input usable.
const aliasKey = /^(?:F(?:1[3-9]|2[0-4])|PageUp|PageDown|Home|End|Insert|Delete|ContextMenu)$/;

export function assignRemoteKey(bindings: RemoteBindings, action: RemoteAction, key: string) {
  if (!aliasKey.test(key)) return { error: 'Use F13–F24, Page Up, Page Down, Home, End, Insert, Delete, or Menu.' } as const;
  if (remoteActions.some(([other]) => other !== action && bindings[other] === key)) {
    return { error: 'That key already controls another action.' } as const;
  }
  return { bindings: { ...bindings, [action]: key } } as const;
}

export function actionForRemoteKey(key: string, bindings: RemoteBindings): Action | undefined {
  return actionForKey(key) ?? remoteActions.find(([action]) => bindings[action] === key)?.[0];
}
