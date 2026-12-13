import { openApprovedLibrary } from './approved-library.mjs';
import { localBootstrap, localCommand } from './local-contract.mjs';
import type { LocalSnapshot } from './local-contract.mjs';
import { startNativePlayback } from './native-playback.mjs';

export async function createLocalController(input: unknown, restoreFocus: () => void, start = startNativePlayback) {
  const bootstrap = localBootstrap.safeParse(input);
  if (!bootstrap.success) throw new Error('Invalid local library bootstrap');
  const { library: config, core, positions } = bootstrap.data;
  const library = await openApprovedLibrary(config);
  const state: LocalSnapshot = {
    items: library.items, positions: { ...positions }, active: null, busy: false,
    paused: true, error: null, tracks: [], fullscreen: false, volume: 100,
  };
  let player: Awaited<ReturnType<typeof startNativePlayback>> | undefined;
  let closing = false;
  let pending: Promise<LocalSnapshot> | undefined;

  async function execute(input: unknown): Promise<LocalSnapshot> {
    const command = localCommand.safeParse(input);
    if (!command.success || closing) return state;
    state.busy = true;
    state.error = null;
    try {
      const data = command.data;
      if (data.action === 'play') {
        if (player || !library.items.some(item => item.id === data.id)) return state;
        const opened = await start({
          core, mediaId: data.id, executable: library.executable, resolveMediaPath: library.resolveMediaPath,
        });
        player = opened;
        state.active = data.id;
        state.paused = true;
        state.fullscreen = false;
        state.volume = 100;
        void opened.finished.then(reason => {
          if (player !== opened) return;
          const resume = opened.savedResume();
          if (resume !== undefined) state.positions[data.id] = resume;
          if (reason === 'failed') state.error = 'Playback ended unexpectedly. Try again from your library.';
          player = undefined;
          state.active = null;
          state.tracks = [];
          if (!closing) restoreFocus();
        });
        try {
          state.tracks = await opened.readTracks();
          await opened.setPaused(false);
          state.paused = false;
        } catch {
          await opened.stop();
          throw new Error('Player initialization failed');
        }
        return state;
      }
      if (!player) return state;
      switch (data.action) {
        case 'stop': await player.stop(); break;
        case 'toggle':
          await player.setPaused(!state.paused);
          state.paused = !state.paused;
          break;
        case 'seek': {
          const duration = library.items.find(item => item.id === state.active)?.durationMs ?? 0;
          const next = await player.readPosition() + data.delta;
          await player.seekTo(Math.max(0, Math.min(duration, next)));
          break;
        }
        case 'audio':
        case 'subtitle':
          if (data.action === 'audio') await player.setAudioTrack(data.id);
          else await player.setSubtitleTrack(data.id);
          state.tracks = await player.readTracks();
          break;
        case 'volume': {
          const volume = Math.max(0, Math.min(100, state.volume + data.delta));
          await player.setVolume(volume);
          state.volume = volume;
          break;
        }
        case 'fullscreen':
          await player.setFullscreen(!state.fullscreen);
          state.fullscreen = !state.fullscreen;
          break;
      }
    } catch {
      state.error = 'The playback request failed. Check that this approved file and mpv are available.';
    } finally {
      state.busy = false;
    }
    return state;
  }

  return {
    snapshot: () => structuredClone(state),
    async command(input: unknown) {
      if (!pending) pending = execute(input);
      const operation = pending;
      try {
        await operation;
        return structuredClone(state);
      } finally {
        if (pending === operation) pending = undefined;
      }
    },
    async close() {
      closing = true;
      await pending;
      if (await player?.stop() === 'failed') throw new Error('Could not finish local playback during shutdown');
    },
  };
}
