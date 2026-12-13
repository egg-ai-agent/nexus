# ADR-0033 — Offline content-provider contract and explicit import review

- Status: Proposed (offline Core software slice only)
- Date: 2026-12-13
- Related requirements: LIB-01, SRC-01–03, ADM-01
- Follows: [ADR-0017](0017-content-provider-boundary.md)
- Review: Owner pending

## Decision

Core accepts manual v1 magnets and v1 torrent file bytes and can register
built-in, explicitly enabled fixture providers that only search an in-memory
list. Discovery returns opaque, short-lived review IDs, safe display
titles, provenance, and source kind. It never returns raw magnets, torrent
bytes, tracker addresses, or credentials. No production provider is enabled.
The caller must supply an authorization check backed by a trusted server
session; this module does not implement or expose an admin endpoint.

Admin import is a separate action bound to the reviewing principal and
candidate ID. Require an explicit declaration of redistribution rights, a
recorded basis and reference, and an explicit disclosure acknowledgement for
potential peer uploads. For uploaded metainfo, require a playable file
selection when more than one file exists. Record the decision in memory and
deduplicate approved candidates by the normalized v1 info hash across
inputs. This deliberately permits only one approved selection per swarm in
this slice. The module never queues or downloads a source.

Normalize [BEP 9](https://www.bittorrent.org/beps/bep_0009.html) BTIH hex
and base32 forms. For [BEP 3](https://www.bittorrent.org/beps/bep_0003.html)
metainfo, hash the exact validated info dictionary; impose bounds on bytes,
nesting, node count, file count, and payload size; reject noncanonical
bencoding, path collisions/traversal, alternate paths/symlinks, and
v2/hybrid metainfo for now. Discard transport hints and original bytes; a
future transfer boundary must independently validate approved metainfo,
transport destinations, rights and quotas. This is not a replacement for
libtorrent's parser or a production torrent import/storage service.

Actual Torznab/Prowlarr HTTP, remote credentials, redirects, DNS and egress
enforcement belong to a subsequent adapter boundary. Cloud providers remain
out of scope. Real peer or tracker traffic is blocked until Phase 4 passes.

## Verification

Exercise the contracts with original synthetic fixtures: canonical hash
equivalence, malformed and oversized data, file safety and selection,
role and candidate binding, expiry, no locator disclosure, rejection without
rights, and deduplication. No network calls or filesystem paths supplied by
an input are executed or opened.
