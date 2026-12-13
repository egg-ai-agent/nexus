# ADR-0034 — Bounded offline WireGuard profile import

- Status: Proposed (offline validation implemented; activation pending)
- Date: 2026-12-13
- Requirements: VPN-01, VPN-02, VPN-03, ADM-01
- Refines: [ADR-0018](0018-provider-independent-wireguard-import.md) and [ADR-0004](0004-vpn-isolation.md)

## Decision

Parse owner-supplied WireGuard configuration text independently of source
or provider. Accept a conservative client profile: one interface, one
peer, a private/public key pair, one IPv4 tunnel address, a port-qualified
endpoint, and the IPv4 default `AllowedIPs`. Optional fields are an IPv6
tunnel address/default, up to four numeric resolver candidates, a preshared
key and persistent keepalive. DNS search domains and loopback stubs are not
resolver candidates. Case-insensitive field names, `#` comments, and CRLF
profiles work. Reject repeated sections or fields, split tunnels, routing
directives, scripts, and every other unrecognized option. Enforce a 16 KiB
input cap and a bounded line length. Only the parser's typed output may
move to a future activation step; never pass the original file to `wg-quick`.

NordVPN remains an optional [supported manual profile source](https://support.nordvpn.com/hc/en-us/articles/51499345558289-How-to-set-up-a-manual-NordVPN-connection-on-Linux-using-WireGuard).
Tests use generated fixtures matching the expected [WireGuard configuration shape](https://www.wireguard.com/quickstart/),
not customer configuration, live VPN traffic, or a claim that every provider
download works unchanged. If an owner download falls outside the validated
subset, reject it without changing fallback or host routing policy.

## Boundary and limits

The [parser](../../services/network/src/wireguard-profile.ts) is a Node-only
module and has no I/O, DNS resolution, privileged setup, or status authority.
The normal description is redacted, and validation errors do not reflect any
file contents. Parsed private data can only be obtained through an explicitly
sensitive method for trusted setup; it is not a renderer or logging payload.
This does not provide memory zeroization or persistent credential protection.
The future authenticated importer must bound its read before handing bytes to
the parser and persist secrets only in protected atomic storage.

Normalized endpoint and DNS values are candidates, not policy. A trusted
control plane must validate an actual endpoint destination, resolving only
that endpoint by exact hostname if needed. Worker DNS must be explicitly
approved and routed via the tunnel. Advertised IPv6 does not enable any
IPv6 route; the Linux gate stays blocked until equivalent IPv6 behavior is
implemented and verified. Do not treat successful validation as an active
connection or as VPN-02 acceptance.

## Verification

Target-independent tests exercise the permitted profile shape, invalid keys,
malformed addresses/endpoints, rejected script and routing fields, encoding
and size limits, and credential redaction. VM-only activation, packet capture,
failure injection and an owner-downloaded test profile remain pending. No host
configuration, credentials, or network traffic are needed for these tests.
