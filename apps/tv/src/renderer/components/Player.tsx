import { useEffect, useReducer } from 'react';
import { Captions, FastForward, Headphones, Pause, Play, Rewind, Square, Volume2, VolumeX } from 'lucide-react';
import type { Playable, PlaybackCommand } from '@nexus/contracts';
import { formatTime } from '@nexus/ui';
import { actionForRemoteKey, isPlainKey } from '../remoteInput';
import type { RemoteBindings } from '../remoteInput';
import { bufferReady, commandPlayer, startPlayer, tick } from '../services/mock';
import type { PlayerState } from '../services/mock';
import { art } from './Catalog';

type Event = PlaybackCommand | { type: 'bufferReady' } | { type: 'tick' };
function update(state: PlayerState, event: Event) {
  if (event.type === 'bufferReady') return bufferReady(state);
  if (event.type === 'tick') return tick(state);
  return commandPlayer(state, event);
}

const playerCommands = {
  playPause: { type: 'toggle' }, stop: { type: 'stop' }, seekBack: { type: 'seek', delta: -10 },
  seekForward: { type: 'seek', delta: 10 }, louder: { type: 'volume', delta: 10 },
  quieter: { type: 'volume', delta: -10 }, mute: { type: 'mute' },
} satisfies Record<string, PlaybackCommand>;

function isTransport(action: string): action is keyof typeof playerCommands {
  return Object.hasOwn(playerCommands, action);
}

export function Player({ item, position, onExit, bindings }: {
  item: Playable; position: number; onExit: (position: number) => void; bindings: RemoteBindings;
}) {
  const [state, dispatch] = useReducer(update, undefined, () => startPlayer(item, position < item.duration ? position : 0));

  useEffect(() => {
    if (state.phase === 'buffering') {
      const timer = window.setTimeout(() => dispatch({ type: 'bufferReady' }), 650);
      return () => window.clearTimeout(timer);
    }
    if (state.phase === 'playing') {
      const timer = window.setInterval(() => dispatch({ type: 'tick' }), 1000);
      return () => window.clearInterval(timer);
    }
  }, [state.phase]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!isPlainKey(event)) return;
      const action = actionForRemoteKey(event.key, bindings);
      if (action === 'back' || event.key === 'Backspace') {
        event.preventDefault();
        if (!event.repeat) onExit(state.position);
        return;
      }
      if (!action || !isTransport(action)) return;
      event.preventDefault();
      if (event.repeat && ['playPause', 'stop', 'mute'].includes(action)) return;
      dispatch(playerCommands[action]);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bindings, onExit, state.position]);

  useEffect(() => {
    if (state.phase === 'stopped') onExit(state.position);
  }, [state.phase, state.position, onExit]);

  const playing = state.phase === 'playing';
  const label = { buffering: 'Buffering simulation…', playing: 'Simulated playback', paused: 'Paused', complete: 'Playback complete', stopped: 'Stopped' }[state.phase];

  return <main className="player" aria-label="Mock player">
    <img src={art(item)} alt="" className="player-art" />
    <div className="player-shade" />
    <span className="demo player-demo">Demo mode</span>
    <section className="player-hud">
      <p className="eyebrow" role="status"><span />{label}</p>
      <h1>{item.title}</h1>
      <progress aria-label="Playback progress" value={state.position} max={state.duration} />
      <p className="player-times"><span>{formatTime(state.position)}</span><span>{formatTime(state.duration)}</span></p>
      <div className="control-row">
        <button className="secondary" data-focus="player-rewind" onClick={() => dispatch(playerCommands.seekBack)}><Rewind size={20} /> 10s</button>
        <button className="primary" data-focus="player-toggle" onClick={() => dispatch(playerCommands.playPause)}>
          {playing ? <Pause size={20} /> : <Play size={20} />} {playing ? 'Pause' : 'Play'}
        </button>
        <button className="secondary" data-focus="player-forward" onClick={() => dispatch(playerCommands.seekForward)}><FastForward size={20} /> 10s</button>
        <button className="secondary" data-focus="player-stop" onClick={() => dispatch(playerCommands.stop)}><Square size={18} /> Stop</button>
        <button className="secondary" aria-pressed={state.subtitles} data-focus="player-subtitles" onClick={() => dispatch({ type: 'subtitles' })}><Captions size={20} /> {state.subtitles ? 'CC on' : 'CC off'}</button>
        <button className="secondary" data-focus="player-audio" onClick={() => dispatch({ type: 'audio' })}><Headphones size={20} /> {state.alternateAudio ? 'Audio 2' : 'Audio 1'}</button>
        <button className="secondary" aria-label={state.muted ? 'Unmute' : 'Mute'} data-focus="player-mute" onClick={() => dispatch(playerCommands.mute)}>
          {state.muted ? <VolumeX size={20} /> : <Volume2 size={20} />} {state.muted ? 'Muted' : `${state.volume}%`}
        </button>
        <button className="secondary" data-focus="player-volume-down" onClick={() => dispatch(playerCommands.quieter)}>Volume −</button>
        <button className="secondary" data-focus="player-volume-up" onClick={() => dispatch(playerCommands.louder)}>Volume +</button>
      </div>
    </section>
  </main>;
}
