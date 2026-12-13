# ADR-0029 — Offline dependency closure rehearsal on Ubuntu Noble

- Status: Proposed (disposable build and container rehearsal only)
- Date: 2026-12-13
- Related requirements: INST-01, UPD-01
- Follows: [ADR-0022](0022-offline-apt-simulation.md), [ADR-0027](0027-offline-release-manifest-authoring.md), and [ADR-0028](0028-amd64-viewer-package.md)
- Review: Owner pending

Resolve and download the unsigned viewer package's required dependencies
using APT and the official Ubuntu 24.04 image's signed Ubuntu repositories.
No recommends, removals, third-party sources or package installation in
the download container. Resolve the base image tag once and use that same
digest for both the download and the independent clean verification
container. This measures a delta against that Ubuntu base, not all possible
Noble installations. Do not claim reproducible downloads across archive
updates; retain the tested bytes and exact package versions for review.

The archive lock is derived from the downloaded Debian packages themselves,
using the same package identity schema as preflight. Store canonical
package-based filenames to avoid APT's version and epoch escaping. Reject
duplicate package names and architectures outside amd64/all. Keep baseline
and test evidence separate from the release artifact directory; the lock is
not signed and does not replace the SBOM or signed manifest.

[The first complete download](https://github.com/egg-ai-agent/nexus/actions/runs/49134527162)
contained 268 archives, more than the previous 256 total-artifact limit.
Set the common preparation, authoring, and verification ceiling to 320
artifacts (including lock and SBOM). The 128 KiB manifest and lock read
limits and per-artifact size and digest verification are unchanged. This
does not change the version 1 format or invalidate existing bundles;
verifiers with the older ceiling must be updated before trying larger bundles.

In a second disposable container with networking disabled and APT sources
disabled, first require that the viewer alone cannot resolve, then install
only the prepared archives. Check the exact installed versions, the
packaged runtime's native dependencies, and a no-change reapply. Do not
install on the runner host, enable a service, or use a physical target.
An installed Ubuntu VM with a real graphical session, rollback of this
actual package set, release signing and physical gates remain separate.
