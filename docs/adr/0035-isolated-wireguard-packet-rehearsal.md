# ADR-0035 — Isolated WireGuard underlay packet rehearsal

- Status: Proposed; synthetic fixture, not the production activation path
- Requirements: VPN-01–03
- Follows: [ADR-0004](0004-vpn-isolation.md) and [ADR-0034](0034-bounded-wireguard-profile-import.md)

Build an isolated Linux lab inside a fresh network and mount namespace on
disposable CI. Its private underlay has a client WireGuard socket and a
fixture peer, linked only by a virtual Ethernet pair. The client tunnel
interface moves into a worker namespace with only loopback and the tunnel.
Apply default-drop input, output and forwarding in that namespace and
permit only IPv4 over WireGuard plus loopback. IPv6 is not enabled for the
worker. Generate throwaway credentials on the runner, never contact a VPN
provider, and never retain packet captures or keys as CI artifacts.

Prove a synthetic ping reaches the peer through the tunnel and the underlay
captures only the expected WireGuard UDP endpoint pair. Inject peer and
route loss and delete the client interface, then test a direct IPv4/IPv6
attempt and that an underlay resolver cannot be reached after tunnel loss.
Require a nonempty capture and no unexpected IP frames. This does not test
production state persistence, host-service/socket access, helper
authorization, an actual NordVPN endpoint, host Wi-Fi or wired interfaces,
or the full physical packet-capture matrix. The real P2P gate stays closed.
