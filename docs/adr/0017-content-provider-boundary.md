# ADR-0017 — Extensible authorized content providers

- Status: Proposed
- Date: 2026-12-13
- Related requirements: LIB-01, SRC-01–03, VPN-02, ADM-01
- Review: Owner pending

## Decision

Separate acquisition/discovery from playback and transfer. Providers return
bounded, typed candidates containing an opaque ID, title, provenance, and
declared source kind. A distinct import operation requires admin review and
recorded distribution rights before creating an accepted source. A provider
cannot grant permission or initiate a transfer. Validate and deduplicate
normalized torrent metadata before queueing an approved import.

| Adapter | Boundary |
|---|---|
| Direct magnet | Manual submission; accept only validated magnet metadata; trackers are data, not permission to contact a host. |
| Torrent file | Bounded upload of a locally supplied metainfo file; strict parser, file selection, path containment and quota checks before registration. |
| Authorized Torznab / Prowlarr | Explicit administrator configuration, no default indexers, allowlisted service endpoints, timeouts, response size/rate limits, scoped credentials and safe diagnostics. Search does not preload torrents, follow result-source redirects, or transfer content. |
| Future cloud | Out of v1 scope; proposed optional metadata or authorized object-storage adapters. Require scoped credentials and separate egress, privacy, provenance, and download review before implementation. |

Production integrations must not trust arbitrary addresses or provider URLs.
Pin a configured destination policy, validate DNS changes and redirects, and
deny unintended local/private destinations unless the specific admin-approved
service address is explicitly allowed. Keep provider API keys server-side;
never return raw locators, keys, or search logs to TV clients. Do not install
arbitrary executable plugins. The isolated worker owns all peer, tracker, DHT
and payload-transfer networking for torrent sources; provider egress must
never proxy those operations. No P2P adapter can run before Phase 4 passes.

## Alternatives and verification

A monolithic downloader-provider is easier initially but would bypass clear
authorization and network boundaries. Start with manual inputs and synthetic
contract fixtures, then test invalid metadata, provenance/rights prompts,
credential redaction, blocked destinations/redirects, and disabled-provider
behavior. Validate a real indexer only with an explicitly authorized source.
