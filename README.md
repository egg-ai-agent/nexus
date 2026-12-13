# Nexus — product and engineering specification

**Status:** Proposed baseline, v0.1 · 11 December 2026

Nexus is a TV-first personal media appliance, developed on an Apple Silicon Mac and installed on a dedicated Intel x64 PC. This repository seed contains documentation, not a runnable application or bootable image.

## Start here

1. [Product requirements](docs/PRD.md) — user experience, scope and acceptance criteria.
2. [Technical architecture](docs/ARCHITECTURE.md) — services, contracts, deployment and threat model.
3. [Implementation roadmap](docs/IMPLEMENTATION.md) — ordered work packages and release gates.
4. [Architecture decision records](docs/adr/README.md) — decision process and initial proposed decisions.
5. [Copilot instructions](.github/copilot-instructions.md) — repository-wide coding agent rules.

Copy this directory into a new Git repository (including the hidden `.github` directory). Read the documents before writing production code. All decisions are proposed until reviewed; hardware-dependent claims are not yet tested. Use only content you are authorised to obtain and redistribute through peer-to-peer protocols.

## First agent task

> Read the PRD, architecture, implementation roadmap and every ADR. Identify any conflicts and missing assumptions. Implement only Phase 0 and the Phase 1 scaffold, using mock services and original or openly licensed fixtures. Write tests and a status report. Do not install operating-system packages on my Mac, change firewall settings, add real VPN credentials, or modify disks. Stop at the phase gate and report the commands, tests, risks and next steps.
