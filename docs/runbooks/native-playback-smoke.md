# Native playback smoke test

This opt-in Phase 2 probe exercises an approved local fixture through mpv,
the authenticated Core socket, and a temporary in-memory SQLite store.
It does not start or change the mock TV app, install software, touch
partitions, or require networking. Run it in the target's active graphical
session once Node and mpv are already available.

Generate an original 12-second 1080p H.264/AAC fixture with an existing
FFmpeg installation, or use an equivalent approved fixture. The command
will not overwrite an existing file:

```sh
fixture_dir="$(mktemp -d)"
ffmpeg -n -f lavfi -i 'testsrc2=size=1920x1080:rate=30' \
  -f lavfi -i 'sine=frequency=440:sample_rate=48000' -t 12 \
  -c:v libx264 -pix_fmt yuv420p -c:a aac -movflags +faststart \
  "$fixture_dir/phase2-1080p.mp4"
npm run verify:native -- "$(command -v mpv)" "$fixture_dir" phase2-1080p.mp4 12000
```

With another fixture, supply its duration in milliseconds (8–60 seconds).
The fixture must resolve to a file inside the supplied, trusted fixture
directory. Use a directory under your control and do not modify it during
the test.

Success prints one JSON record with the video format and dimensions, the
requested seek position, observed playback position, saved position, and
position after reopening playback. The test verifies that mpv reports
1920×1080 H.264, the clock advances, and Core resumes within 500 ms of the
saved position. Both sessions terminate after the check.

Record OS, architecture, mpv version and fixture details with the output.
The [Ubuntu CI job](../../.github/workflows/ci.yml) runs the same check with
a generated fixture, real mpv, a virtual X11 display, and null audio output.
This probe does **not** establish hardware decoding, audible output, subtitle
rendering, dropped-frame limits, or Electron-to-mpv focus handoff. Collect
those separately on the physical target before passing Phase 2. The Phase 1
[`verify:desktop` check](../PHASE-0-1.md#implementation-and-verification--2026-12-13)
remains separate.
