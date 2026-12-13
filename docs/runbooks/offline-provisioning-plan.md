# Simulate offline provisioning dependencies

This command checks whether signed local packages can be resolved against a
snapshot of the candidate host's package database. Run without elevation on
an installed Ubuntu 24.04 amd64 system (a disposable VM is preferred for
development). Use an immutable owner-controlled bundle and a trusted key
obtained outside that bundle.

```sh
npm run plan:release -- /path/to/bundle /separate/trusted/nexus.pem /existing/staging
```

The command first performs [host and archive preflight](provisioning-preflight.md).
Then it runs APT in simulation mode with no download, removal, network
sources, or host APT configuration. It reads a copy of the host package
status and removes its own scratch directory afterwards.

Success reports `offline-plan-checked`, planned installs or replacements,
packages already at the exact signed version, and configuration operations.
Existing versions being replaced appear as `previousVersion`. The result
always includes `installationAuthorized: false`. Missing dependencies,
invalid inputs, removals, or actions not in the signed inventory fail
closed. No maintainer scripts, service changes or package installation
occur. A successful plan is not evidence of install or rollback; rehearse
those independently in a disposable VM. See
[ADR-0022](../adr/0022-offline-apt-simulation.md).
