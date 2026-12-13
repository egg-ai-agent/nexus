import { librarySchema, playbackCommandSchema, scenarioSchema } from '@nexus/contracts';
import type { Media, Playable, Scenario } from '@nexus/contracts';
import fixtures from '../../../../../tests/fixtures/library.json';

export interface LibraryService {
  browse(scenario: Scenario, signal: AbortSignal): Promise<Media[]>;
}

export const mockLibrary: LibraryService = {
  async browse(scenario, signal) {
    scenarioSchema.parse(scenario);
    await new Promise<void>((resolve, reject) => {
      signal.throwIfAborted();
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', abort);
        resolve();
      }, 220);
      function abort() {
        clearTimeout(timer);
        reject(signal.reason);
      }
      signal.addEventListener('abort', abort, { once: true });
    });
    if (scenario === 'error') throw new Error('Demo library unavailable');
    return librarySchema.parse(scenario === 'empty' ? [] : fixtures);
  },
};

export const vpnLabel: Record<Scenario, string> = {
  normal: 'Not configured', offline: 'Offline', empty: 'Not configured', error: 'Not configured',
  'vpn-ready': 'Simulated ready', 'vpn-connecting': 'Simulated connecting',
  'vpn-degraded': 'Simulated degraded', 'vpn-blocked': 'Simulated blocked',
};

export function playbackBlock(media: Playable, scenario: Scenario) {
  if (media.source === 'missing') return 'No playable source is available for this title.';
  if (media.source === 'restricted' && scenario !== 'vpn-ready') {
    return scenario === 'offline'
      ? 'This title is unavailable offline. Local titles still work.'
      : 'VPN blocked. Try the simulated ready scenario in Settings.';
  }
}

export type PlayerState = {
  phase: 'buffering' | 'playing' | 'paused' | 'complete' | 'stopped';
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
  subtitles: boolean;
  alternateAudio: boolean;
};

export function startPlayer(item: Playable, position: number): PlayerState {
  return { phase: 'buffering', position, duration: item.duration, volume: 80, muted: false, subtitles: false, alternateAudio: false };
}

export function bufferReady(state: PlayerState): PlayerState {
  return state.phase === 'buffering' ? { ...state, phase: 'playing' } : state;
}

export function tick(state: PlayerState): PlayerState {
  if (state.phase !== 'playing') return state;
  const position = Math.min(state.position + 1, state.duration);
  return { ...state, position, phase: position === state.duration ? 'complete' : 'playing' };
}

export function commandPlayer(state: PlayerState, input: unknown): PlayerState {
  const command = playbackCommandSchema.parse(input);
  if (state.phase === 'stopped') return state;
  switch (command.type) {
    case 'stop': return { ...state, phase: 'stopped' };
    case 'toggle':
      if (state.phase === 'complete') return { ...state, phase: 'buffering', position: 0 };
      if (state.phase === 'buffering') return state;
      return { ...state, phase: state.phase === 'playing' ? 'paused' : 'playing' };
    case 'seek': {
      const position = Math.max(0, Math.min(state.duration, state.position + command.delta));
      const phase = position === state.duration ? 'complete' : state.phase === 'complete' ? 'paused' : state.phase;
      return { ...state, position, phase };
    }
    case 'volume': return { ...state, volume: Math.max(0, Math.min(100, state.volume + command.delta)), muted: false };
    case 'mute': return { ...state, muted: !state.muted };
    case 'subtitles': return { ...state, subtitles: !state.subtitles };
    case 'audio': return { ...state, alternateAudio: !state.alternateAudio };
  }
}
