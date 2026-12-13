# ADR-0005 — Verified torrent byte ranges

- Status: Proposed
- Date: 2026-12-11
- Owner / reviewer: TBD
- Acceptance date: TBD
- Related requirements: PLAY-03, SRC-02, SRC-03
- Supersedes: none

## Context
Playback must seek and buffer without reading unverified sparse data.

## Decision
Python libtorrent worker with deadline-based scheduling, verified reads, private core range broker, one active session; manual authorised imports only.

## Alternatives considered
WebTorrent; qBittorrent sequential files; download-only.

## Consequences and tradeoffs
Complex range/cancellation handling, peer variability and native binding dependency.

## Verification / acceptance gate
Binding spike, controlled lawful fixture, malformed metadata, range integrity, seek/timeout and upload-policy tests. See https://www.libtorrent.org/streaming.html.
