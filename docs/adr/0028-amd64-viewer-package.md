# ADR-0028 — Unsigned amd64 viewer package rehearsal

- Status: Proposed (CI build and extraction rehearsal, not a release)
- Date: 2026-12-13
- Related requirements: INST-01, BOOT-01, UPD-01
- Follows: [ADR-0008](0008-build-deployment.md), [ADR-0019](0019-local-library-desktop-mode.md),
  and [ADR-0027](0027-offline-release-manifest-authoring.md)
- Review: Owner pending

Build a data-only Debian package on Ubuntu 24.04 amd64 from the pinned
Electron distribution, Node runtime, runtime JavaScript dependency, built
renderer, and compiled same-user supervisor. Install paths are all under
`/opt/nexus/viewer`. Keep the existing supervisor's relative runtime layout
so the package does not depend on npm or a development checkout.
Normalize timestamps and file modes, use deterministic compression and
root ownership in the archive, and retain the Electron helper's sandbox mode.
The package has no maintainer scripts, service units, viewer credentials,
local media, or OS configuration. Building never elevates or installs it.

Use a CI extraction rehearsal to verify metadata and launch the packaged
supervisor with its packaged Node and Electron, against synthetic media and
an mpv protocol double. Restore root ownership and mode only inside the
temporary extraction tree so Electron runs sandboxed under a non-root user.
No signed distribution, complete offline dependency closure, licence/SBOM
audit, physical playback or appliance activation is implied.
