# Rehearse the graphical viewer service in an Ubuntu VM

Use a disposable Ubuntu 24.04 amd64 VM and an unprivileged graphical
login with a user service manager and an active
`graphical-session.target`. The rehearsal uses the **same-user** local
library supervisor, not the future split-account appliance. Nothing in
this runbook changes a Mac's system services or verifies the physical PC.

## Render and validate

Build Nexus and prepare a small approved local library with the
[local library runbook](local-library.md). Confirm `npm run verify:local-desktop`
works. Render the unit into a scratch directory first:

```sh
unit_dir="$(mktemp -d)"
npm run --silent render:viewer-unit -- "$(command -v node)" \
  "$PWD/dist/native-smoke/tools/local-tv.mjs" /absolute/private/library.json \
  > "$unit_dir/nexus-viewer.service"
systemd-analyze --user --man=no verify "$unit_dir/nexus-viewer.service"
```

When the rehearsal VM has an installed viewer package, render the unit
with `/opt/nexus/viewer/bin/node` and
`/opt/nexus/viewer/dist/native-smoke/tools/local-tv.mjs` instead of the
checkout runtime. Record which package and runtime produced the result.

Check that the same three paths appear in the unit, the graphical session
has `DISPLAY` in its user-manager environment, and the manifest and state
directory belong to the viewer. Do not enable linger or apply unrelated
system changes to make the rehearsal pass. A session that does not own
`graphical-session.target` needs session integration work first.

## Rehearse, then record evidence

In the disposable VM only, place a copy at
`~/.config/systemd/user/nexus-viewer.service` after confirming it will not
overwrite an existing unit. Reload the user manager and start the unit
manually in the graphical session before enabling autostart.

```sh
systemctl --user daemon-reload
systemctl --user start nexus-viewer.service
systemctl --user status nexus-viewer.service
journalctl --user -u nexus-viewer.service -b
```

1. Verify that the local library window loads. `Type=exec` only confirms
   supervisor execution; check the window or desktop evidence for readiness.
2. Start a fixture and seek. Stop the service with
   `systemctl --user stop nexus-viewer.service`. Verify that the mpv and
   Electron children exit, then start the service again and verify resume.
3. Inject a bad path into a **scratch manifest** and check that starts are
   bounded and ultimately rate-limited, not a restart loop. Restore the
   original manifest before further tests.
4. If testing user-session autostart, enable the unit inside the VM, log
   out and back in, and verify one instance starts and stops with the
   session. Remove or disable the test unit after the rehearsal.

Record Ubuntu/systemd versions, exact commands, observed journal or viewer
results, and any failed behavior.

## CI evidence and its limits

The [Ubuntu workflow](../../.github/workflows/ci.yml) runs two complementary
checks under a real systemd user manager and a synthetic session target:

- The [supervisor policy rehearsal](../../tools/provision/verify-viewer-manager.mjs)
  uses a desktop double to check the DISPLAY guard and restart limit.
- The [packaged graphical rehearsal](../../tools/provision/verify-viewer-graphical.mjs)
  runs the extracted viewer with the normal sandbox under Xvfb. It finds the
  X11 window in the user unit's cgroup, initiates playback with a keypress,
  and checks that stopping the session saves a final SQLite checkpoint. It
  then injects a crash into the fixture unit and checks that systemd starts a
  new window and that playback resumes at the saved position. The mpv
  protocol double is deliberate: real decode is tested separately.

Both checks use temporary runtime links and must not run against a real
session. Xvfb checks neither a display manager's login/autostart integration
nor GPU, HDMI, real remote input, or production seat behavior. Keep those
as separate VM and physical gates. See
[ADR-0026](../adr/0026-graphical-viewer-user-unit.md).
