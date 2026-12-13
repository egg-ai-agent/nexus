# Inspect provisioning inputs on the target

This is a read-only development command. It does not stage, install, upgrade,
partition, or require elevation. Use only an independently trusted public key
and an owner-controlled, immutable bundle. See the
[offline bundle verifier](offline-release-verification.md).

```sh
npm run preflight:release -- /path/to/verified-bundle /separate/trusted/nexus.pem /existing/staging
```

The tool requires an Ubuntu 24.04 amd64 Linux environment and refuses a
known live Ubuntu boot. The archive inventory in the signed dependency lock
uses the following shape (names and versions are illustrative):

```json
{
  "schemaVersion": 1,
  "archives": {
    "nexus-viewer_0.1.0-1_amd64.deb": {
      "package": "nexus-viewer",
      "version": "0.1.0-1",
      "architecture": "amd64"
    }
  }
}
```

The bundled package names must match the lock exactly. Preflight reads
archive metadata via `dpkg-deb` without running maintainer scripts. A success
report has `status: "input-checked"` and `installationAuthorized: false`; it
only reflects the bundle, host metadata, and current staging free space. The
check does not solve dependencies, account for expanded installation space,
prove hardware identity, detect every live environment, or establish
rollback readiness. Do not use it as approval to make any changes.
