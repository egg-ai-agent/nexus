# Snapshot Core state and rehearse rollback

The state command uses SQLite's backup API, so a committed write still
in the WAL is included. It validates the result and publishes a private,
self-contained database at a **new** path. The destination parent must be
an existing owner-only directory (mode 0700). Use trusted Core directories
and trusted recovery media. The command does not stop Core, switch releases
or overwrite an existing state file.

Before a planned update, pause new playback writes and take a checkpoint
using the account that owns the database:

```sh
npm run snapshot:state -- /private/core/live.sqlite /private/backups/before-update.sqlite
```

To prepare a recovery copy, use the archived database as the source and a
fresh path as the destination:

```sh
npm run snapshot:state -- /private/backups/before-update.sqlite /private/core/recovered.sqlite
```

Existing files or SQLite sidecars at the destination are rejected. Keep the
live file for investigation; do not point a running process at a replacement.
For any future deployment rollback, stop and quiesce the service, verify
the intended release and database provenance, and check schema compatibility
before switching service configuration and re-running health checks.
Provider credentials are not part of this state backup.

## Disposable rehearsal

The Linux CI regression suite uses two synthetic **data-only** Debian
packages with no maintainer scripts. The test builds and signs them with
an ephemeral key, stages and reverifies each release, and invokes dpkg
against a fresh temporary root with its own package database. It installs
and reapplies the first version, installs an intentionally unhealthy
candidate, reinstalls the prior version, then prepares a fresh database
using the pre-update checkpoint. It verifies the restored package version,
payload and playback position without writing the host package database.

The [offline viewer rehearsal](rehearse-offline-viewer.md#rehearse-the-offline-viewer-install-on-a-clean-ubuntu-container)
also upgrades and downgrades the actual viewer package on a clean Ubuntu
container and checks fresh-path recovery using the packaged Core.

Neither check is a production installer or health supervisor. Real maintainer
scripts, service transitions, offline dependencies in the installed base,
interrupted update/power-loss recovery and human recovery still need a
disposable amd64 VM and target rehearsal. See
[ADR-0024](../adr/0024-sqlite-rollback-snapshots.md).
