# ADR-0006 — SQLite and bounded cache

- Status: Proposed
- Date: 2026-12-11
- Owner / reviewer: TBD
- Acceptance date: TBD
- Related requirements: CACHE-01, CACHE-02, PLAY-02
- Supersedes: none

## Context
256 GB nominal SSD; preserve free space and progress.

## Decision
SQLite single-writer core; worker-managed cache, 100 GiB initial adjustable cap and min 25 GiB or 12% reserve; pin and active-reader protection.

## Alternatives considered
Fixed cache partition; PostgreSQL; unbounded cache.

## Consequences and tradeoffs
Simple operation but requires reliable allocation accounting and recovery.

## Verification / acceptance gate
Disk-full, concurrent writes, interrupted transfer, pinned/active eviction and DB restore tests.
