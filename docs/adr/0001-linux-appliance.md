# ADR-0001 — Linux appliance base

- Status: Proposed
- Date: 2026-12-11
- Owner / reviewer: TBD
- Acceptance date: TBD
- Related requirements: BOOT-01, INST-01
- Supersedes: none

## Context
Dedicated older x64 PC; Windows 10 is past normal support. Owner permits replacement after backup.

## Decision
Ubuntu 24.04 LTS amd64, minimal Xorg session with unprivileged autologin; separate OS provisioning from app.

## Alternatives considered
Windows kiosk; LibreELEC/Kodi; newer Ubuntu LTS after testing.

## Consequences and tradeoffs
More OS ownership than Kodi; existing supported packages and predictable lifecycle.

## Verification / acceptance gate
Live USB GPU/audio/network/SSD validation; explicit erase confirmation and successful recovery boot.
