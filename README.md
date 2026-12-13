# Nexus

Nexus is a TV-first personal media appliance designed for an Intel x64 PC and developed on Apple Silicon. This repository contains a **mock TV demo** and a separate **opt-in native local library** under Phase 2 validation. It is not an appliance release and does not make VPN or peer connections or provide an installer.

## Run the demo

Use the Node version in [.nvmrc](.nvmrc) and npm. With Node already available, no macOS system packages are needed.

```sh
npm ci
npx install-electron
npm run build
npm start
```

For browser-based UI development, run `npm run dev` and open the loopback URL Vite prints. Electron always loads the built local bundle, not a dev server. Rebuild before restarting Electron to see changes.

Use arrows to move, Enter to select, and Escape to go back. In Search you can use the on-screen keyboard or type directly. Settings → Demo scenarios simulates offline, empty/error, and VPN states. Resume positions last only until the demo closes.

For real local media with an existing mpv installation, see the [approved local library runbook](docs/runbooks/local-library.md). The default demo does not expose native controls or local file paths.

## Verify

```sh
npm run lint
npm run typecheck
npm test
npx playwright install --only-shell chromium
npm run test:e2e
npm run verify:desktop  # after npm run build and npx install-electron
npm run verify:local-desktop  # same sandbox; local mode with an mpv protocol double
```

The desktop check requires a GUI-capable environment and a working OS sandbox. The [Ubuntu amd64 CI workflow](.github/workflows/ci.yml) uses a disposable runner with Xvfb; do not disable the Electron sandbox for local runs.

## Specification and gate

- [Product requirements](docs/PRD.md)
- [Architecture](docs/ARCHITECTURE.md) and [decision records](docs/adr/README.md)
- [Implementation roadmap](docs/IMPLEMENTATION.md)
- [Phase 0–1 review and evidence](docs/PHASE-0-1.md)
- [Repository instructions](.github/copilot-instructions.md)

The original decisions are proposed, not owner-approved. Use only media you are authorised to obtain and, where applicable, redistribute. No real peer traffic before the Linux isolation gate.
