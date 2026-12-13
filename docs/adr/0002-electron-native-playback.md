# ADR-0002 — Electron and native mpv

- Status: Proposed
- Date: 2026-12-11
- Owner / reviewer: TBD
- Acceptance date: TBD
- Related requirements: UI-01, PLAY-01, PLAY-04
- Supersedes: none

## Context
Need cross-platform custom TV UI and efficient video decode on Skylake.

## Decision
Electron React UI with sandbox; separate native mpv window and JSON IPC; shared logical input.

## Alternatives considered
Qt/QML; Tauri; browser video; Kodi skin.

## Consequences and tradeoffs
Electron RAM cost; native window focus/OSD integration must be proven; avoids browser codec constraints.

## Verification / acceptance gate
Measure RAM, focus and 1080p playback; validate VA-API and sandbox on target. If failure, revisit via ADR.
