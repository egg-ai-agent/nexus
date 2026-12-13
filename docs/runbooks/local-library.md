# Run the approved local TV library

The normal `npm start` remains the mock demo. Native local mode is opt-in,
requires an existing mpv executable, and opens no LAN service. Use
owner-controlled, read-only-to-untrusted-users fixture directories. Create a
separate existing owner-only state directory for SQLite (mode 0700 on
Unix). Do not use a shared or system directory.

Create a private JSON manifest outside the repository. Example paths are
placeholders; supply paths from the machine running Nexus:

```json
{
  "stateDirectory": "/absolute/private/nexus-state",
  "library": {
    "executable": "/absolute/path/to/mpv",
    "roots": { "fixtures": "/absolute/approved/fixtures" },
    "items": [
      {
        "id": "sample-1080p",
        "title": "Local 1080p sample",
        "root": "fixtures",
        "file": "sample.mp4",
        "durationMs": 12000
      }
    ]
  }
}
```

Run `npm run start:local -- /absolute/private/library.json`. Titles are mapped
by stable IDs, so don't reuse an ID for different media. Set an accurate
duration from your own metadata or probe; Nexus rejects a changed duration
for a registered ID rather than silently invalidating resume history.
Files must resolve inside their approved root and use MP4 or MKV. Tracks
come from the file; use embedded audio and subtitles for this mode.

Electron lists approved titles and exposes playback controls. mpv has a
separate window; return to the TV window to operate the on-screen controls
if the player has native focus. Use **Stop** (or Escape in the TV window) for
a final save. If the player crashes, the last successfully recorded checkpoint
is retained. Runtime errors shown to viewers intentionally omit paths and
credentials.

For a supervised shutdown, stop the launcher, not mpv or Electron directly.
The supervisor waits for a desktop ready acknowledgement. On SIGINT or
SIGTERM it requests a graceful stop and keeps Core available for the final
checkpoint. An unready or unresponsive desktop is terminated after a bounded
grace period and reported as failure. See
[ADR-0025](../adr/0025-desktop-supervisor-lifecycle.md).

For an isolated software check, use the same command with `--verify` and a
short, approved fixture and scratch state directory. It opens the real
sandboxed desktop renderer, plays the first title, stops it, and checks
that focus returns to the title tile. This is distinct from
[decoder/seek/resume validation](native-playback-smoke.md); real window-manager
handoff, audio and subtitle rendering still need target evidence.
