# Nexus repository instructions

Read `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/IMPLEMENTATION.md`, `docs/adr/README.md` and relevant ADRs before changes. Treat accepted ADRs as binding until superseded. Proposed ADRs need owner review before committing to their decisions. If requirements conflict, stop and document the conflict rather than silently selecting a different stack. Work one phase at a time and reference requirement IDs.

- Develop on macOS ARM64; target Ubuntu 24.04 Linux amd64. Mock Linux-only services on Mac. Never run destructive disk, root firewall or VPN commands on developer machine. Require explicit local confirmation for target disk erase.
- Use TypeScript strict mode, Python type annotations, typed schema validation at every trust boundary, dependency lockfiles, focused modules and tests. No arbitrary shell commands from user input, disabled Electron sandbox, renderer Node integration, raw secret logging or hard-coded credentials.
- Keep torrent engine isolated from host networking. Never add a fallback route or allow host DNS to fix connectivity. No real peer networking before isolation tests pass; test using authorised original/openly licensed media only. No bundled unauthorised discovery/indexes or DRM bypass.
- Follow least privilege. Keep root helper narrow, fixed operations; viewer non-admin. Validate filesystem containment, range reads, resource limits and auth. Do not trust remote content or torrent metadata.
- Maintain cross-platform interfaces and mock adapters. Do not claim GPU, remote, boot or VPN hardware acceptance based on mocked tests. Document actual results.
- Add or supersede ADR before changing OS, framework, service boundaries, data contracts, networking, storage policy, authentication, packaging or other consequential decision. Do not overwrite accepted history.
- Each PR includes requirement IDs, tests, commands run/results, security impact, ADRs affected and documentation. Explain any blocked tests or deviations. Do not make unrelated changes.
- Release only verified amd64 artifacts with signed manifest, SBOM, documented migration and rollback. No signing secrets in git.

Initial task: Phase 0 and Phase 1 scaffold only. Use mock providers, report unresolved assumptions, stop at gate.
