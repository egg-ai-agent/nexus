import { useCallback, useEffect, useRef, useState } from 'react';
import { isDirection } from '@nexus/input';
import type { LocalApi, LocalCommand, LocalSnapshot } from '../desktop/local-contract.mjs';
import { RemoteSettings } from './components/RemoteSettings';
import { actionForRemoteKey, isPlainKey } from './remoteInput';
import type { RemoteBindings } from './remoteInput';
import { moveFocus, selectFocusedControl, useRestoreFocus } from './useFocus';

export function LocalLibrary({ api }: { api: LocalApi }) {
  const [state, setState] = useState<LocalSnapshot>();
  const [unavailable, setUnavailable] = useState(false);
  const [lastId, setLastId] = useState('');
  const [remoteBindings, setRemoteBindings] = useState<RemoteBindings>({});
  const pending = useRef(false);
  const epoch = useRef(0);
  const active = state?.active ?? '';
  const first = state?.items[0]?.id ?? '';

  useRestoreFocus(active, active ? 'toggle' : lastId && `media-${lastId}`, first, first && `media-${first}`);

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const generation = epoch.current;
      if (!pending.current) {
        try {
          const next = await api.snapshot();
          if (!disposed && !pending.current && generation === epoch.current) {
            setState(next);
            setUnavailable(false);
          }
        } catch {
          if (!disposed) setUnavailable(true);
        }
      }
      if (!disposed) timer = setTimeout(() => { void refresh(); }, 350);
    }
    void refresh();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [api]);

  const command = useCallback(async (input: LocalCommand) => {
    if (pending.current) return;
    pending.current = true;
    epoch.current++;
    if (input.action === 'play') setLastId(input.id);
    try {
      setState(await api.command(input));
      setUnavailable(false);
    } catch {
      setUnavailable(true);
    } finally {
      pending.current = false;
    }
  }, [api]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!isPlainKey(event)) return;
      const action = actionForRemoteKey(event.key, remoteBindings);
      if (action && isDirection(action)) {
        event.preventDefault();
        moveFocus(action);
      } else if (action === 'select') {
        selectFocusedControl(event);
      } else if (action === 'back' && active) {
        event.preventDefault();
        if (!event.repeat) void command({ action: 'stop' });
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, command, remoteBindings]);

  const current = state?.items.find(item => item.id === active);
  const audio = state?.tracks.filter(track => track.type === 'audio') ?? [];
  const subtitles = state?.tracks.filter(track => track.type === 'sub') ?? [];

  return <main className="shell page" aria-busy={!state || state.busy}>
    <h1>{current?.title ?? 'Local library'}</h1>
    {(unavailable || state?.error) && <p role="alert">{unavailable ? 'Local library is unavailable.' : state?.error}</p>}
    {!state && !unavailable && <p role="status">Loading approved titles…</p>}
    {state && !active && (state.items.length
      ? <div className="media-grid">{state.items.map(item => {
        const position = state.positions[item.id];
        return <button key={item.id} className="secondary" data-focus={`media-${item.id}`}
          onClick={() => { void command({ action: 'play', id: item.id }); }}>
          {item.title}{typeof position === 'number' && position > 0 ? ' · Resume' : ''}
        </button>;
      })}</div>
      : <p>No titles have been approved for this library.</p>)}
    {state && !active && <RemoteSettings bindings={remoteBindings} onChange={setRemoteBindings} />}
    {state && active && <>
      <div className="control-row" aria-label="Playback controls">
        <button className="primary" data-focus="toggle" onClick={() => { void command({ action: 'toggle' }); }}>{state.paused ? 'Play' : 'Pause'}</button>
        <button className="secondary" data-focus="backward" onClick={() => { void command({ action: 'seek', delta: -10_000 }); }}>Back 10s</button>
        <button className="secondary" data-focus="forward" onClick={() => { void command({ action: 'seek', delta: 10_000 }); }}>Forward 10s</button>
        <button className="secondary" data-focus="stop" onClick={() => { void command({ action: 'stop' }); }}>Stop</button>
        <button className="secondary" data-focus="fullscreen" onClick={() => { void command({ action: 'fullscreen' }); }}>{state.fullscreen ? 'Exit fullscreen' : 'Fullscreen'}</button>
        <button className="secondary" data-focus="quieter" onClick={() => { void command({ action: 'volume', delta: -10 }); }}>Volume −</button>
        <button className="secondary" data-focus="louder" onClick={() => { void command({ action: 'volume', delta: 10 }); }}>Volume +</button>
      </div>
      {audio.length > 0 && <section className="settings-panel">
        <h2>Audio</h2>
        <div className="control-row">{audio.map(track => <button key={track.id} className="secondary" data-focus={`audio-${track.id}`}
          aria-pressed={!!track.selected} onClick={() => { void command({ action: 'audio', id: track.id }); }}>
          {track.title || track.lang || `Audio ${track.id}`}
        </button>)}</div>
      </section>}
      {subtitles.length > 0 && <section className="settings-panel">
        <h2>Subtitles</h2>
        <div className="control-row">
          <button className="secondary" data-focus="subtitle-off" aria-pressed={!subtitles.some(track => track.selected)}
            onClick={() => { void command({ action: 'subtitle', id: 'no' }); }}>Off</button>
          {subtitles.map(track => <button key={track.id} className="secondary" data-focus={`subtitle-${track.id}`}
            aria-pressed={!!track.selected} onClick={() => { void command({ action: 'subtitle', id: track.id }); }}>
            {track.title || track.lang || `Subtitles ${track.id}`}
          </button>)}
        </div>
      </section>}
    </>}
  </main>;
}
