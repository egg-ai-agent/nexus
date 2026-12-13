# Rehearse the offline viewer install on a clean Ubuntu container

Use Docker on a disposable Linux amd64 CI runner or VM. First [build the
unsigned viewer package](build-viewer-package.md) there. Do not use this as a
provisioner on the appliance or the development Mac; the verification step
installs packages only inside a throwaway container.

```sh
output="$(mktemp -d)"
bash tools/release/rehearse-offline-viewer.sh "$archive" "$output"
```

The download container follows the [official Ubuntu 24.04 image](https://hub.docker.com/_/ubuntu)
and records the resolved digest. APT uses the image's signed Ubuntu sources
in [download-only mode](https://manpages.ubuntu.com/manpages/noble/man8/apt-get.8.html),
omitting recommends and disallowing removals. The host does not run APT.
The verification container starts from the same image digest with [no network](https://docs.docker.com/engine/network/drivers/none),
no configured APT sources, and the artifacts mounted read-only. It checks
that the viewer alone cannot resolve, installs the closure, compares each
installed version against its archive, runs `mpv --version`, checks linked
libraries and the bundled Node version, then verifies reapply leaves package
state unchanged. No graphical session or appliance service is started.

To rehearse rollback, build a second viewer archive with a higher Debian
version from the same source and pass it as the third argument. The rehearsal
keeps that candidate outside the release inventory. It writes and snapshots a
playback position using the installed Core, upgrades, writes a new position,
and reinstalls the exact prior version. It checks that dependency versions are
unchanged and recovers the old position to a fresh path without overwriting
the live database. CI runs this variant. See
[ADR-0030](../adr/0030-packaged-viewer-rollback-rehearsal.md).

On success the command publishes `viewer-offline-rehearsal/` inside the
specified private directory. `artifacts/` contains only the `.deb` files and
`dependency-lock.json`. The image digest and hashes of the initial dpkg status
and signed Ubuntu index files are kept beside it as build evidence. CI uses
the same command and discards its working files; it does not distribute a
release. Keep the exact archives from any reviewed build: package versions
may change when Ubuntu updates its mirror metadata.

This measures dependency closure for the recorded container baseline, not
for an arbitrary Ubuntu install. It does not supply a reviewed SBOM or a
Nexus signature. For a release, supply the SBOM, [author and sign the release
manifest](author-release-manifest.md), and [simulate the signed bundle](offline-provisioning-plan.md)
against the actual clean VM. Verify graphical login and service activation,
rollback, and recovery separately there. See [ADR-0029](../adr/0029-offline-viewer-dependency-rehearsal.md).
