# ADR-0011 — Isolate the Phase 1 TV demonstration

- Status: Proposed (reversible prototype only; no production approval)
- Date: 2026-12-13
- Owner / reviewer: Nexus owner, pending
- Acceptance date: Pending
- Related requirements: UI-01–04, LIB-02, PLAY-01–03, VPN-03, REM-01
- Supersedes: none

## Context

The scaffold needs to exercise the viewing journey before the core and native
player exist. A mock must not become a selectable production provider or imply
a verified VPN. The seed ADRs are directional until reviewed.

## Decision

Build a private npm workspace on Node 24 LTS with React, TypeScript, Vite,
Tailwind utilities/design tokens, and Electron. The desktop loads only its built
renderer from a private in-memory session on a local custom origin. No preload,
IPC handlers, or privileged services are necessary for this prototype. Browser
preview is a test harness for the same renderer, not a supported client.
Use validated in-memory fixtures behind a renderer-side mock adapter. DTOs
are prototype view contracts, not a versioned core API. Simulated health uses
its own naming and every view exposes a demo label. Packaging is deliberately
out of scope: the build generates a demo bundle, never release artifacts.

## Alternatives considered

Early core/preload IPC scaffolding (premature contract and privileged surface);
browser-only UI (cannot check Electron defaults or startup).

## Consequences and tradeoffs

No native video, system settings, persistent progress or simulated trust
available to a production application. Phase 2 must introduce a distinct
entry point and validate both sides of any real IPC boundary. Tools are pinned
for repeatable tests and subject to reassessment after the sandbox/target spike.

## Verification / acceptance gate

Validate fixture and command schemas, test geometric focus and route return,
exercise keyboard-only viewing and recovery, and verify sandbox activation
inside the actual Electron renderer without weakening OS security.
