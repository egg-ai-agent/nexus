# Author a release manifest for offline signing

Start with an owner-controlled, prepared artifact directory containing only
the final `.deb` files, `dependency-lock.json`, and `sbom.json`. Use the
[dependency lock format](provisioning-preflight.md) and record each exact
package name, version and architecture. Complete the usual package metadata
and SBOM review separately.

Render the manifest **outside the artifact directory**. Redirecting stdout
into that directory would change the input set before the renderer starts.

```sh
manifest_dir="$(mktemp -d)"
npm run --silent render:release-manifest -- /absolute/path/to/artifacts 0.3.0 \
  > "$manifest_dir/manifest.json"
```

The renderer works offline, does not change the artifact directory, and does
not accept any signing key. It validates the inventory, attributes and hashes
of the input files; it does not build packages, inspect Debian package headers,
or establish SBOM accuracy. Keep the files stable while reviewing and signing.

The release owner signs the **exact emitted bytes** in the separate offline
signing environment (for example, [OpenSSL 3's Ed25519 signing](https://docs.openssl.org/3.5/man1/openssl-pkeyutl/#ed25519-and-ed448-algorithms)
with `pkeyutl -sign -rawin` and an owner-held key). Sign only after a
successful render. Put the resulting raw 64-byte signature
(`manifest.sig`) and the unmodified manifest (`manifest.json`) alongside
the reviewed artifacts in a fresh bundle. Never put the private key there or
in this repository. Before transfer, run the
[offline verifier](offline-release-verification.md) with the independently
distributed public key; use [preflight](provisioning-preflight.md) on Ubuntu
to verify actual archive identity. See
[ADR-0027](../adr/0027-offline-release-manifest-authoring.md).
