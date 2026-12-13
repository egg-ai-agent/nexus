# Phase 3 appliance provisioning architecture (proposed)

Follows [ADR-0001](../adr/0001-linux-appliance.md),
[ADR-0008](../adr/0008-build-deployment.md), and
[ADR-0010](../adr/0010-updates-recovery.md). This is not an installer or an
authorization to install on the target.

- **Install boundary:** Standard Ubuntu 24.04 LTS amd64 manual install first.
  A human verifies backup/restore, selects the internal disk by identity and
  capacity, and confirms erasure in the OS installer. Nexus provisioning
  runs only on the installed OS and never partitions, formats, or guesses a
  destination disk. No custom ISO for v1.
- **BootGuard installation gate:** After owner approval of the destination,
  create a non-secret EFI partition and a LUKS2-backed system with encrypted
  swap and all persistent appliance paths inside that boundary. Generate
  unique volume and USB credentials on the installed appliance environment,
  not on the media build server. Use separate installer, primary key, and
  backup media; test backup USB and independent offline recovery before
  commissioning. Install and verify the signed early-boot image, kernel
  command-line policy, root-device binding, and locked-state behavior before
  enabling appliance autostart. If the manual Ubuntu installer cannot
  produce this profile, validate a staged post-install boot-image and
  enrollment flow in a disposable VM; do not ship the weaker baseline.
  See [ADR-0031](../adr/0031-full-disk-encryption-and-physical-usb-boot-authentication.md)
  and the [BootGuard VM acceptance plan](../runbooks/bootguard-vm-acceptance.md).
- **Artifact and preflight:** Publish separately signed, versioned amd64
  debs plus a lock of supported Ubuntu package versions, offline dependency
  bundle, checksums, and an SBOM. Verify signature, archive hashes, OS,
  architecture, space, and mixed-version compatibility before changing state.
  A preflight-only mode reports what would change; a dry run never enables
  units, writes service configuration, or changes networking. The
  [offline verifier](../runbooks/offline-release-verification.md) implements
  signature and bundle-integrity checks. The [read-only host preflight](../runbooks/provisioning-preflight.md)
  adds Ubuntu/architecture checks, staging free space and Debian archive
  identity checks. The [offline provisioning plan](../runbooks/offline-provisioning-plan.md)
  simulates dependency resolution against a package-status snapshot using
  only signed local archives. [Verified release staging](../runbooks/stage-verified-release.md)
  publishes a reverified copy to an owner-only, versioned store. Package
  installation, activation, and rollback remain pending.
  [Manifest authoring](../runbooks/author-release-manifest.md) prepares exact
  bytes for a separate offline signer; the command never receives a private key.
  The [unsigned viewer package rehearsal](../runbooks/build-viewer-package.md)
  puts the existing same-user runtime under `/opt/nexus/viewer` and tests it
  from a scratch extraction. The [offline dependency rehearsal](../runbooks/rehearse-offline-viewer.md)
  builds the unsigned archive closure for one recorded Ubuntu base, then
  exercises install and reapply in a separate network-disabled container.
  Neither check validates the installed VM baseline or the production
  split-account service package.
- **Runtime identities:** Core owns its SQLite database and socket in a
  private runtime directory. A dedicated viewer owns the Xorg graphical
  session and launches Electron as a user service; mpv runs under the same
  unprivileged viewer. Keep the authenticated desktop/Core boundary narrow;
  production credentials need an owner-authorized OS handoff (see
  [ADR-0014](../adr/0014-private-player-bridge.md)). A separate owner account
  can enter recovery; no default remote admin, root login, or viewer sudo.
- **Provision sequence:** Verification → staged artifacts → service users
  and permissions → install packages → validate units and session config →
  start Core → backend readiness → enable the viewer session → verify the
  home/fallback screen. Apply changes idempotently with managed-file markers;
  preserve owner configuration and never enable networking for the future
  worker. Core failure shows offline/recovery status rather than looping
  indefinitely. Use bounded restart limits and persistent service logs with
  redaction and storage limits. The [local supervisor handshake](../adr/0025-desktop-supervisor-lifecycle.md)
  now supports readiness and bounded graceful stop. The future service unit
  must signal the supervisor before terminating its children. The
  [graphical viewer rehearsal](../runbooks/graphical-viewer-vm.md) renders a
  same-user unit with that policy for disposable VM testing; the production
  cross-account service and real session activation are still pending.
- **Recovery and rollback:** Keep the prior verified release; checkpoint and
  back up the DB using a consistent SQLite copy before migrating. Test fresh
  installs, reapply, interrupted apply, invalid signatures, dependency gaps,
  migration failure, and restore compatibility on an amd64 VM first. Manual
  owner recovery can disable the viewer session and restore the known-good
  release and matching DB, preserving all encryption and BootGuard checks.
  Boot recovery uses separately verified offline media, not a locked-screen shell. No silent fallback outside the app's security
  boundary. The [state-snapshot and rollback rehearsal](../runbooks/state-snapshot-and-rollback.md)
  implements SQLite copy-to-new-path and a synthetic package rollback in CI;
  it does not switch live state or activate an appliance.
- **Gate:** On the target, verify manual USB install and owner-confirmed disk
  selection, run the roadmap's ten boot trials and kill/recovery tests, prove
  rollback, and record actual boot and recovery metrics. Do not move Phase 4
  network controls into provisioning just to obtain a successful boot.
