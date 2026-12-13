# ADR-0018 — Provider-independent WireGuard import, including NordVPN

- Status: Proposed
- Date: 2026-12-13
- Related requirements: VPN-01–03, ADM-01
- Follows: [ADR-0004](0004-vpn-isolation.md)
- Review: Owner pending

## Decision

Treat NordVPN as one source of an owner-downloaded standard WireGuard profile.
NordVPN documents a [supported Linux manual WireGuard download](https://support.nordvpn.com/hc/en-us/articles/51499345558289-How-to-set-up-a-manual-NordVPN-connection-on-Linux-using-WireGuard).
The owner uses the provider's supported account flow outside Nexus and imports
the resulting file through the future authenticated admin path. Do not
automate provider login, extract keys from NordLynx, use undocumented tokens,
or require a vendor daemon. If an account cannot export a supported profile,
the provider stays unavailable, not bypassed.

Nexus does **not** invoke the vendor's host-wide `wg-quick` example. The
privileged helper validates a bounded profile, permits only supported
interface/peer keys, and rejects scripts/hooks and unsupported routing
directives. Secrets are written atomically to root-only storage and never
appear in command arguments, environment, renderer responses, logs or
diagnostic exports. Keep profile type generic: provider labels are metadata
only; route policy is owned by Nexus.

Use the Phase 4 dedicated namespace and OS-enforced default-deny boundary.
Only WireGuard's encrypted outer transport can leave via the host; no direct
worker output, fallback route, or host DNS/IPv6 escape is permitted. Resolve
only the VPN server endpoint in the trusted control plane and use a
tunnel-routed approved resolver for worker DNS. Disable worker IPv6 unless
equivalent tunnel routing and leak tests pass. Track an authenticated
WireGuard handshake plus in-namespace connectivity and DNS evidence; a stale
probe, missing interface, invalid config or restart must keep the worker
blocked. Keep the UI usable for local media and report unconfigured/connecting/
degraded/blocked without claiming verified routing prematurely.

## Verification

Use generated test keys and a disposable Linux VM with synthetic traffic.
Verify endpoint rotation, tunnel and DNS loss, boot/restart, IPv4/IPv6
routes, physical-uplink capture, credential redaction and worker inability
to bypass network policy. The design does not pass VPN-02; a real Phase 4
review is required before any transfer. No Mac changes are part of this work.
