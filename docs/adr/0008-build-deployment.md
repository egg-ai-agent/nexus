# ADR-0008 — Native x64 CI and USB deployment

- Status: Proposed
- Date: 2026-12-11
- Owner / reviewer: TBD
- Acceptance date: TBD
- Related requirements: INST-01, INST-02
- Supersedes: none

## Context
Mac ARM64 developer, Intel x64 deployment.

## Decision
Native Ubuntu x64 CI, signed manifest and packages; official Ubuntu USB + provisioner first, custom interactive Autoinstall ISO later.

## Alternatives considered
Cross-compile everything on Mac; immediate custom ISO; Windows executable.

## Consequences and tradeoffs
CI/VM setup; safer iteration and avoids ARM/native dependency mismatch.

## Verification / acceptance gate
Verify release on clean amd64 VM and physical PC; wrong disk/architecture, offline install and recovery tests.
