import { Delete, RotateCcw, Search as SearchIcon } from 'lucide-react';
import type { Media, Scenario } from '@nexus/contracts';
import type { ReactNode } from 'react';
import { MediaGrid } from './Catalog';
import { vpnLabel } from '../services/mock';

const rows = ['ABCDEFGHIJ', 'KLMNOPQRST', 'UVWXYZ0123', '456789'];

export function Search({ query, change, items, onSelect }: {
  query: string; change: (query: string) => void; items: Media[];
  onSelect: (item: Media, focus: string) => void;
}) {
  const results = query.trim() ? items.filter(item =>
    `${item.title} ${item.genre}`.toLowerCase().includes(query.trim().toLowerCase())) : [];
  return <section className="page">
    <h1>Search</h1>
    <div className="search-query" aria-live="polite" aria-label="Search query">
      <SearchIcon size={24} /> {query || 'Search titles or genres'}
    </div>
    <div className="keyboard" role="group" aria-label="On-screen keyboard">
      {rows.map(row => <div className="keyboard-row" key={row}>
        {[...row].map(letter => <button className="secondary" key={letter} data-focus={`key-${letter}`} onClick={() => change(query + letter)}>{letter}</button>)}
      </div>)}
      <div className="control-row keyboard-edit">
        <button className="secondary" data-focus="key-space" onClick={() => change(query + ' ')}>Space</button>
        <button className="secondary" data-focus="key-delete" onClick={() => change(query.slice(0, -1))}><Delete size={19} /> Delete</button>
        <button className="secondary" data-focus="key-clear" onClick={() => change('')}>Clear</button>
      </div>
    </div>
    <div className="shelf">
      <h2>Results</h2>
      {results.length ? <MediaGrid items={results} shelf="search" onSelect={onSelect} /> :
        <p role="status">{query.trim() ? 'No matching titles. Try another search.' : 'Enter a title or genre to begin.'}</p>}
    </div>
  </section>;
}

const scenarios: { id: Scenario; label: string }[] = [
  { id: 'normal', label: 'Default' }, { id: 'offline', label: 'Offline' },
  { id: 'empty', label: 'Empty library' }, { id: 'error', label: 'Library error' },
  { id: 'vpn-ready', label: 'VPN ready' }, { id: 'vpn-connecting', label: 'VPN connecting' },
  { id: 'vpn-degraded', label: 'VPN degraded' }, { id: 'vpn-blocked', label: 'VPN blocked' },
];

export function Settings({ scenario, onScenario, calm, onCalm, children }: {
  scenario: Scenario; onScenario: (scenario: Scenario) => void; calm: boolean; onCalm: () => void; children: ReactNode;
}) {
  return <section className="page">
    <h1>Settings</h1>
    <section className="settings-panel">
      <h2>Viewing preferences</h2>
      <button className="secondary" data-focus="settings-motion" aria-pressed={calm} onClick={onCalm}>Reduce motion: {calm ? 'On' : 'Off'}</button>
    </section>
    <section className="settings-panel">
      <h2>Demo scenarios</h2>
      <p role="status">Mock VPN: {vpnLabel[scenario]}. No connection is created or verified.</p>
      <div className="control-row">{scenarios.map(option => <button key={option.id} className="secondary"
        data-focus={`scenario-${option.id}`} aria-pressed={scenario === option.id}
        onClick={() => onScenario(option.id)}>{option.label}</button>)}</div>
    </section>
    {children}
  </section>;
}

export function LibraryStatus({ status, onRetry, onSettings }: {
  status: 'loading' | 'error' | 'empty'; onRetry: () => void; onSettings: () => void;
}) {
  if (status === 'loading') return <section className="page" aria-busy="true">
    <h1>Loading the library…</h1>
    <div className="media-grid" aria-hidden="true">{[0, 1, 2].map(key => <div key={key} className="skeleton" />)}</div>
  </section>;
  return <section className="page">
    <h1>{status === 'error' ? 'Library unavailable' : 'Your library is empty'}</h1>
    <p role="status">{status === 'error' ? 'Try loading again or choose another demo scenario.' : 'Switch to the default demo to browse sample titles.'}</p>
    <div className="control-row">
      {status === 'error' && <button className="primary" data-focus="retry" onClick={onRetry}><RotateCcw size={19} /> Retry</button>}
      <button className="secondary" data-focus="open-settings" onClick={onSettings}>Open settings</button>
    </div>
  </section>;
}
