# ADR-0003 — Modular services

- Status: Proposed
- Date: 2026-12-11
- Owner / reviewer: TBD
- Acceptance date: TBD
- Related requirements: ADM-01, SRC-01, VPN-02
- Supersedes: none

## Context
UI cannot be trusted with network privileges or secrets.

## Decision
Core Node service, separate Python libtorrent worker, narrow root helper, typed UNIX sockets; no torrent code in UI/core.

## Alternatives considered
Monolithic Electron; Docker composition; remote API backend.

## Consequences and tradeoffs
More IPC and lifecycle complexity; privilege boundaries and replaceable services.

## Verification / acceptance gate
Schema/auth/peer credential tests, process restart and filesystem isolation.
