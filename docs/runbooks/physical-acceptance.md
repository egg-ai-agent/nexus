# Nexus v1 physical acceptance checklist

**Status: open.** Run after the corresponding virtual/CI checks, on the
approved Intel i5-6500 system and intended TV. No disk erase, repartitioning,
firmware key enrollment or production credential changes are authorized
by this checklist. Obtain explicit approval where needed and collect only
redacted evidence. Record firmware, Ubuntu build, device models and commit.

- [ ] **INST-01 / discovery:** [Live-USB discovery](live-usb-discovery.md),
  read-only inventory and observed UEFI behavior, known-good backups and
  recovery media; positive target-disk identification before any approval.
- [ ] **BOOT-01–05 / BootGuard:** Validate firmware trust, signed-image
  enforcement, locked display, cold-boot latency, actual chassis USB ports,
  invalid/missing key behavior, hot-plug, approved removal policy and
  recovery boot. Validate power interruption and trusted update rollback.
  Use the [BootGuard matrix](bootguard-vm-acceptance.md).
- [ ] **BOOT-01/02 / graphical appliance:** Ten cold boots into the real
  TV session and bounded recovery after viewer, Core, or player failure.
- [ ] **PLAY / LIB:** Record hardware decode, display modes, HDMI sound,
  subtitle rendering, sustained authorised playback and focus handoff.
- [ ] **VPN-01–03:** Capture the real wired/Wi-Fi interfaces with synthetic
  traffic only. Exercise route, tunnel, resolver, IPv6, and interface
  failures; prove the worker cannot send clear traffic or use host resolvers.
- [ ] **REM / ADM:** Verify the real receiver/remote mapping, repeat and
  wake behavior, and the paired phone fallback on an approved LAN.
- [ ] **INST-01 / UPD-01:** Verify transfer and signatures on the physical
  appliance, encrypted installation and recovery, database restore and
  no insecure fallback after power loss or update interruption.

Keep these results distinct from automated tests in the
[implementation roadmap](../IMPLEMENTATION.md). Incomplete physical gates
block shipment, not independent software development.
