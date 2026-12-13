# ADR-0027 — Deterministic manifest authoring without signing keys

- Status: Proposed (release tooling only)
- Date: 2026-12-13
- Related requirements: INST-01, UPD-01
- Follows: [ADR-0020](0020-offline-release-verifier.md), [ADR-0021](0021-readonly-provisioning-preflight.md),
  and [ADR-0023](0023-verified-release-staging.md)
- Review: Owner pending

## Decision

Author a version 1 release manifest from a prepared directory containing
only regular Debian archives, an offline dependency lock, and an SBOM.
Require the lock to identify every archive and package exactly once.
Use the offline verifier's manifest schema and bounded SHA-256 reader so
authoring and verification agree. Sort by filename and serialize stable UTF-8
JSON without build timestamps or host paths. Write bytes only to stdout;
do not create, read, or request signing keys.

The release owner reviews the artifacts and signs the exact emitted bytes
using the separate offline signing process. The public trust key is
distributed independently. Keep the artifact directory immutable during
authoring/signing and use the existing verifier on the assembled result.
Manifest authoring declares the intended Ubuntu amd64 target; it is not
evidence that archives match their lock's Debian metadata or that the SBOM
is correct. Those are separate preflight and review steps.

## Verification

Use ephemeral keys only in tests. Check deterministic output across
timestamps and repeated runs, rejection of unlisted archives and links,
and round-trip compatibility with verification and staging. No release
packages, production signatures, or physical acceptance are produced.
