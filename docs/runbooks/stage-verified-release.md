# Stage a verified release without installing it

Use an existing owner-only directory (mode 0700) on a filesystem you
control and a separately trusted Ed25519 public key. Keep the delivery
bundle separate and do not modify it or the store during verification.
No elevation or networking is required.

```sh
npm run stage:release -- /path/to/delivery /separate/trusted/nexus.pem /existing/private/store
```

The tool verifies the delivery, copies only signed inputs into a private
scratch directory, verifies the copy, and publishes it as `release-<version>`.
Only the staging store is writable. The JSON report includes the manifest
digest and always says `installationAuthorized: false`. Run
[offline dependency planning](offline-provisioning-plan.md) against this
staged directory before rehearsing any future installation in a disposable VM.

Rerunning with the identical manifest returns `already-staged`. Different
bytes at the same version are rejected. If an existing copy is damaged,
investigate and quarantine it yourself; the tool never overwrites it.
If the process was interrupted, verify the process is stopped before
inspecting a leftover `.incoming-*` directory or `.lock-<version>` marker.
Neither is a staged release, and the utility does not automatically delete
leftovers from other invocations. Keep published contents immutable and
reverify before any privileged use. See
[ADR-0023](../adr/0023-verified-release-staging.md).
