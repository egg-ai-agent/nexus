# ADR-0010 — Verified updates and rollback

- Status: Proposed
- Date: 2026-12-11
- Owner / reviewer: TBD
- Acceptance date: TBD
- Related requirements: UPD-01, BOOT-02
- Supersedes: none

## Context
Consumer-like reliability with owner-managed software.

## Decision
Signed manifest + checksums, stage release, DB backup, health gate, rollback compatible versions; bounded service restart; separate OS patching.

## Alternatives considered
Blind auto-update; immutable A/B OS immediately; manual overwrite.

## Consequences and tradeoffs
Rollback/migration complexity; manual OS restore initially.

## Verification / acceptance gate
Reject tampered release, simulate interrupted update, rollback DB/app and recover via admin login.
