# ADR-0009 — Authenticated local management

- Status: Proposed
- Date: 2026-12-11
- Owner / reviewer: TBD
- Acceptance date: TBD
- Related requirements: ADM-01, ADM-02
- Supersedes: none

## Context
Owner needs Mac/phone administration without public exposure.

## Decision
Loopback default; explicit LAN pairing, TLS trust verification, scoped roles, rate limits, session expiry, CSRF, key-only optional SSH; no root UI.

## Alternatives considered
Unauthenticated LAN; public admin; cloud account.

## Consequences and tradeoffs
Pairing/certificate setup overhead; physical access is residual risk.

## Verification / acceptance gate
LAN auth/CSRF, pairing, privilege escalation, secret redaction and network exposure tests.
