# ADR-0007 — Remote-independent input

- Status: Proposed
- Date: 2026-12-11
- Owner / reviewer: TBD
- Acceptance date: TBD
- Related requirements: REM-01, REM-02, UI-02
- Supersedes: none

## Context
PDP Solis 049-044 exact receiver compatibility unknown.

## Decision
Logical action abstraction; keyboard/HID first; validate IR receiver with actual unit; paired phone or proven HID remote fallback.

## Alternatives considered
Assume Flirc; Bluetooth pairing; hard-code Xbox events.

## Consequences and tradeoffs
May require different receiver/remote; no promise of Xbox button or wake support.

## Verification / acceptance gate
Capture exact remote input/repeats and pass full viewing journey; disclose incompatibility if fallback used. Flirc warning: https://docs.flirc.io/flirc-usb/Graphical%20User%20Interface/.
