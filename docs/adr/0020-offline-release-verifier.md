# ADR-0020 — Read-only offline release bundle verification

- Status: Proposed (Phase 3 development utility; release approval pending)
- Date: 2026-12-13
- Related requirements: INST-01, UPD-01
- Follows: [ADR-0008](0008-build-deployment.md), [ADR-0010](0010-updates-recovery.md)
- Review: Owner pending

## Decision

A portable, unprivileged verifier accepts a bundle directory and a trusted
Ed25519 SPKI public key obtained independently of that bundle. Verify the raw
manifest bytes against a detached 64-byte signature before parsing. A v1
manifest specifies a version, the Ubuntu 24.04 amd64 target, and required
package, offline dependency lock and SBOM artifacts. Each flat artifact name
has an exact byte length and SHA-256 digest. Stream large files and refuse
symlinks, nonregular files, unsupported manifests and unexpected entries.

The verifier does not scan hardware, execute an installer, install packages,
or open a network connection. This is only the bundle-integrity part of
preflight: checking the installed OS, dependency compatibility, signed package
formats, rollback policy, and staging the exact verified bytes are separate
requirements. A verifier result is not authorization to install from a
mutable USB. Reverify inside owned staging before use and protect the
verification-to-install boundary.

## Verification

Test with ephemeral signing keys and synthetic files. Cover authentic
bundles, wrong keys, tampering, path traversal, duplicate/extra entries,
symlinks, wrong target and missing artifacts. No production keys or signed
releases are created. Phase 3 and release gates remain open.
