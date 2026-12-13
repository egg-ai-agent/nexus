# ADR-0004 — Fail-closed WireGuard isolation

- Status: Proposed
- Date: 2026-12-11
- Owner / reviewer: TBD
- Acceptance date: TBD
- Related requirements: VPN-01, VPN-02, VPN-03
- Supersedes: none

## Context
Torrent traffic must not escape if tunnel or UI fails.

## Decision
Dedicated namespace with only loopback and WireGuard, host-born encrypted socket, default-deny nftables, no veth or host route, private DNS; worker unprivileged.

## Alternatives considered
Application proxy; global host VPN; firewall-only filtering.

## Consequences and tradeoffs
Requires Linux integration and provider-compatible profile; LAN/admin outside tunnel; not anonymity guarantee.

## Verification / acceptance gate
Packet capture all failure paths, DNS/IPv6, host socket escape and restart tests; no real P2P before pass. See https://www.wireguard.com/netns/.
