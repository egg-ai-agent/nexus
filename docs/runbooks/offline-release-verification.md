# Verify a provisioner bundle offline

This read-only utility validates bundle integrity. It does not install files,
verify the running OS, or authorize disk operations. No release keys, real
bundles, or appliance acceptance are established by the test fixtures.

Use the repository’s pinned Node runtime and installed dependencies. Supply
the owner-approved Ed25519 **public** key via an authenticated, separate
channel; never use a key that arrived inside the bundle or pass a private
key to the tool.

```sh
npm run verify:release -- /path/to/bundle /separate/trusted/nexus-ed25519.pem
```

The bundle has only `manifest.json`, `manifest.sig`, and the artifacts
declared in the manifest. The signature is 64 raw bytes over the exact UTF-8
manifest bytes, not hex, base64, or a reserialized JSON object. Each package
(`.deb`), offline dependency lock (`.json`) and SBOM (`.json`) has a flat
filename, exact length and SHA-256 digest. The verifier expects schema version
1 and an Ubuntu 24.04 amd64 target. See
[ADR-0020](../adr/0020-offline-release-verifier.md) for the trust boundary.

Success prints a JSON summary of the verified manifest version, target,
and artifact count. Failure exits nonzero. Treat the artifact directory as
immutable while verifying. Future installation must verify owner-controlled
staging and compatibility before touching the target; a successful check
against a USB directory is not an installation authorization.
