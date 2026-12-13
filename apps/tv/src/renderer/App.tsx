import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Aperture, CircleHelp, Search as SearchIcon, Settings as Gear } from 'lucide-react';
import type { Media, Playable, Scenario } from '@nexus/contracts';
import { isDirection } from '@nexus/input';
import { Detail, Home, MediaGrid, positionFor } from './components/Catalog';
import type { Positions } from './components/Catalog';
import { LibraryStatus, Search, Settings } from './components/Discovery';
import { Player } from './components/Player';
import { RemoteSettings } from './components/RemoteSettings';
import { actionForRemoteKey, isPlainKey } from './remoteInput';
import type { RemoteBindings } from './remoteInput';
import { mockLibrary, playbackBlock } from './services/mock';
import { moveFocus, selectFocusedControl, useRestoreFocus } from './useFocus';

const tabs = [
  ['home', 'Home'], ['library', 'Library'], ['movies', 'Movies'], ['series', 'Series'],
  ['search', 'Search'], ['settings', 'Settings'],
] as const;
type Tab = typeof tabs[number][0];
type Route = { kind: Tab } | { kind: 'detail'; item: Media } | { kind: 'player'; item: Playable };
type View = { route: Route; focus: string };
type Load = { status: 'loading' | 'error' } | { status: 'ready'; items: Media[] };

export function App() {
  const [views, setViews] = useState<View[]>([{ route: { kind: 'home' }, focus: '' }]);
  const [scenario, setScenario] = useState<Scenario>('normal');
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState('');
  const [calm, setCalm] = useState(false);
  const [pointer, setPointer] = useState(false);
  const [positions, setPositions] = useState<Positions>({});
  const [filters, setFilters] = useState<Partial<Record<Tab, string>>>({});
  const [remoteBindings, setRemoteBindings] = useState<RemoteBindings>({});

  const view = views[views.length - 1]!;
  const route = view.route;
  const items = load.status === 'ready' ? load.items : [];
  const player = route.kind === 'player' ? route.item : undefined;

  useEffect(() => {
    const controller = new AbortController();
    mockLibrary.browse(scenario, controller.signal).then(
      result => {
        if (!controller.signal.aborted) setLoad({ status: 'ready', items: result });
      },
      () => {
        if (!controller.signal.aborted) setLoad({ status: 'error' });
      },
    );
    return () => controller.abort();
  }, [scenario, retry]);

  function selectTab(tab: Tab) {
    if (tab === route.kind) return;
    const root: View = { route: { kind: 'home' }, focus: `nav-${tab}` };
    setViews(tab === 'home' ? [{ ...root, focus: '' }] : [root, { route: { kind: tab }, focus: '' }]);
  }

  function open(next: Route, origin?: string) {
    if (next.kind === route.kind && !('item' in next)) return;
    const active = origin ?? (document.activeElement as HTMLElement | null)?.dataset.focus ?? '';
    setViews(previous => [
      ...previous.slice(0, -1),
      { route, focus: active },
      { route: next, focus: '' },
    ]);
  }

  const back = useCallback(() => {
    setViews(previous => previous.length > 1 ? previous.slice(0, -1) : previous);
  }, []);

  const exitPlayer = useCallback((position: number) => {
    if (player) setPositions(previous => ({ ...previous, [player.id]: position }));
    back();
  }, [back, player]);

  const changeQuery = (value: string) => setQuery(value.slice(0, 60));
  const detail = (item: Media, origin: string) => open({ kind: 'detail', item }, origin);
  const play = (item: Playable, origin: string) => {
    if (!playbackBlock(item, scenario)) open({ kind: 'player', item }, origin);
  };

  const catalogStatus = load.status !== 'ready' ? load.status : items.length ? 'ready' : 'empty';
  const collection = route.kind === 'library' || route.kind === 'movies' || route.kind === 'series';
  const entries = collection ? items.filter(item => item.kind !== 'episode'
    && (route.kind === 'library' || (route.kind === 'movies' ? item.kind === 'movie' : item.kind === 'series'))) : [];
  const genres = [...new Set(entries.map(item => item.genre))].sort();
  const genre = collection ? filters[route.kind] ?? '' : '';
  const selectedGenre = genres.includes(genre) ? genre : '';
  const block = route.kind === 'detail' && route.item.kind !== 'series' ? playbackBlock(route.item, scenario) : undefined;

  function defaultFocus() {
    switch (route.kind) {
      case 'player': return 'player-toggle';
      case 'settings': return 'settings-motion';
      case 'search': return catalogStatus === 'ready' ? 'key-A' : 'open-settings';
      case 'detail':
        if (route.item.kind === 'series') {
          const episode = items.find(item => item.kind === 'episode' && item.seriesId === route.item.id);
          return episode ? `episodes-${episode.id}` : 'back';
        }
        return block ? 'back' : 'detail-play';
      default:
        if (catalogStatus === 'error') return 'retry';
        if (catalogStatus === 'empty') return 'open-settings';
        if (route.kind === 'home') return 'hero-play';
        return 'filter-all';
    }
  }

  useRestoreFocus(route, view.focus, route.kind === 'settings' ? 'settings' : catalogStatus, defaultFocus());

  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (!isPlainKey(event)) return;
      const action = actionForRemoteKey(event.key, remoteBindings);
      if (action) setPointer(false);
      if (action && isDirection(action)) {
        event.preventDefault();
        moveFocus(action);
      } else if (action === 'select') {
        selectFocusedControl(event);
      } else if (!player && (action === 'back' || (event.key === 'Backspace' && route.kind !== 'search'))) {
        event.preventDefault();
        if (!event.repeat) back();
      } else if (route.kind === 'search' && catalogStatus === 'ready') {
        if (event.key === 'Backspace') {
          event.preventDefault();
          setQuery(value => value.slice(0, -1));
        } else if (/^[a-z0-9 ]$/i.test(event.key)) {
          event.preventDefault();
          setQuery(value => (value + event.key).slice(0, 60));
        }
      }
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [back, catalogStatus, player, remoteBindings, route.kind]);

  if (player) return <div data-calm={calm} data-pointer={pointer} onPointerMove={() => setPointer(true)}><Player item={player} position={positionFor(player, positions)} onExit={exitPlayer} bindings={remoteBindings} /></div>;

  return <div className="shell" data-calm={calm} data-pointer={pointer} onPointerMove={() => setPointer(true)}>
    <header className="topbar">
      <div className="brand"><Aperture size={28} aria-hidden="true" /> Nexus</div>
      <nav aria-label="Primary">
        {tabs.map(([id, label]) => <button key={id} data-focus={`nav-${id}`}
          aria-current={route.kind === id ? 'page' : undefined}
          onClick={() => selectTab(id)}>
          {id === 'search' && <SearchIcon size={17} />}
          {id === 'settings' && <Gear size={17} />}
          {label}
        </button>)}
      </nav>
      <span className="demo"><span /> Demo mode</span>
    </header>
    {scenario === 'offline' && <p className="offline" role="status">Offline simulation · Local titles are still available</p>}
    <main>
      {route.kind === 'detail' && <>
        <button className="back-button secondary" data-focus="back" onClick={back}><ArrowLeft size={18} /> Back</button>
        <Detail item={route.item} episodes={items.filter(item => item.kind === 'episode' && item.seriesId === route.item.id)
          .sort((a, b) => a.kind === 'episode' && b.kind === 'episode' ? a.season - b.season || a.number - b.number : 0)}
          positions={positions} onSelect={detail} onPlay={play} block={block} />
      </>}
      {route.kind === 'settings' && <Settings scenario={scenario} calm={calm} onCalm={() => setCalm(value => !value)}
        onScenario={next => { if (next !== scenario) { setLoad({ status: 'loading' }); setScenario(next); } }}>
        <RemoteSettings bindings={remoteBindings} onChange={setRemoteBindings} />
      </Settings>}
      {route.kind !== 'settings' && route.kind !== 'detail' && catalogStatus !== 'ready' &&
        <LibraryStatus status={catalogStatus} onRetry={() => { setLoad({ status: 'loading' }); setRetry(value => value + 1); }}
          onSettings={() => open({ kind: 'settings' })} />}
      {route.kind === 'home' && catalogStatus === 'ready' &&
        <Home items={items} positions={positions} onSelect={detail} onPlay={play} onCollection={kind => open({ kind })} />}
      {collection && catalogStatus === 'ready' && <section className="page">
        <h1>{tabs.find(([id]) => id === route.kind)?.[1]}</h1>
        <div className="control-row filters" aria-label="Genre filters">
          {['', ...genres].map(value => <button key={value} className="secondary" data-focus={value ? `filter-${value}` : 'filter-all'}
            aria-pressed={selectedGenre === value} onClick={() => setFilters(previous => ({ ...previous, [route.kind]: value }))}>{value || 'All genres'}</button>)}
        </div>
        {entries.length > 0 ? <MediaGrid shelf={route.kind} items={entries.filter(item => !selectedGenre || item.genre === selectedGenre)} onSelect={detail} /> :
          <p role="status">No titles in this collection.</p>}
      </section>}
      {route.kind === 'search' && catalogStatus === 'ready' && <Search items={items} query={query} change={changeQuery} onSelect={detail} />}
    </main>
    <footer className="footer"><CircleHelp size={17} /><span><kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd> Navigate</span><span><kbd>Enter</kbd> Select</span><span><kbd>Esc</kbd> Back</span></footer>
  </div>;
}
