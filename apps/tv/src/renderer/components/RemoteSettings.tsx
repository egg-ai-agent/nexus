import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { assignRemoteKey, isPlainKey, remoteActions } from '../remoteInput';
import type { RemoteAction, RemoteBindings } from '../remoteInput';

export function RemoteSettings({ bindings, onChange }: {
  bindings: RemoteBindings; onChange: (bindings: RemoteBindings) => void;
}) {
  const [capture, setCapture] = useState<RemoteAction>();
  const [error, setError] = useState('');

  function receive(event: KeyboardEvent<HTMLButtonElement>, action: RemoteAction) {
    if (capture !== action || !isPlainKey(event.nativeEvent) || event.key === 'Tab') return;
    event.preventDefault();
    if (event.repeat) return;
    if (event.key === 'Escape') {
      setCapture(undefined);
      setError('');
      return;
    }
    const result = assignRemoteKey(bindings, action, event.key);
    if ('error' in result) {
      setError(result.error);
      return;
    }
    onChange(result.bindings);
    setCapture(undefined);
    setError('');
  }

  return <section className="settings-panel" aria-label="Remote controls">
    <h2>Remote controls</h2>
    <p>Add keyboard keys for this session. The default controls still work.</p>
    <div className="control-row">
      {remoteActions.map(([action, label]) => <button key={action} className="secondary"
        data-focus={`remote-${action}`} onKeyDown={event => receive(event, action)}
        onBlur={() => { setCapture(undefined); setError(''); }}
        onClick={() => { setCapture(action); setError(''); }}>
        {label}: {bindings[action] ?? 'Default'}
      </button>)}
      <button className="secondary" data-focus="remote-reset"
        onClick={() => { onChange({}); setCapture(undefined); setError(''); }}>
        Reset remote controls
      </button>
    </div>
    {capture && <p role="status">{error || 'Press a key on the remote, or Esc to cancel.'}</p>}
  </section>;
}
