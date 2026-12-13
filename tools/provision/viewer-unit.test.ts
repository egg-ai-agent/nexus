import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderViewerUnit } from './viewer-unit.mjs';

const inputs = { node: '/usr/bin/node', supervisor: '/opt/nexus/local-tv.mjs', manifest: '/data/my library.json' };
const analyzer = '/usr/bin/systemd-analyze';

describe('BOOT-01 / BOOT-02 graphical viewer service rehearsal', () => {
  it('renders a bounded user service without ordering the target after itself', () => {
    const unit = renderViewerUnit(inputs);
    expect(unit).toContain('PartOf=graphical-session.target\nAfter=graphical-session-pre.target\nConditionEnvironment=DISPLAY');
    expect(unit).toContain('ExecStart=:"/usr/bin/node" "/opt/nexus/local-tv.mjs" "/data/my library.json"');
    expect(unit).toContain('StartLimitIntervalSec=60\nStartLimitBurst=3');
    expect(unit).toContain('KillMode=mixed\nKillSignal=SIGTERM\nTimeoutStopSec=15s');
    expect(unit).toContain('Restart=on-failure');
    expect(unit).toContain('WantedBy=graphical-session.target');
    expect(unit).not.toMatch(/^After=graphical-session.target$|\b(?:sudo|network-online.target|no-sandbox|ExecStop=)/m);
  });

  it('keeps spaces, quotes, specifiers and dollar signs literal', () => {
    const unit = renderViewerUnit({ ...inputs, manifest: '/data/100% "$HOME" \\ library.json' });
    expect(unit).toContain(String.raw`ExecStart=:"/usr/bin/node" "/opt/nexus/local-tv.mjs" "/data/100%% \"$HOME\" \\ library.json"`);
  });

  it('rejects relative paths and attempted directive injection', () => {
    for (const manifest of ['library.json', '/ok\nExecStart=/bin/sh', '/ok\rUser=root', '/bad\0path']) {
      expect(() => renderViewerUnit({ ...inputs, manifest })).toThrow(/absolute.*no control characters/);
    }
  });

  it('emits only the unit on CLI success and no unit on failure', () => {
    const script = fileURLToPath(new URL('./viewer-unit.mts', import.meta.url));
    const call = (manifest: string) => spawnSync(process.execPath, [script, inputs.node, inputs.supervisor, manifest], {
      encoding: 'utf8', timeout: 5000,
    });
    const ok = call(inputs.manifest);
    expect(ok.status).toBe(0);
    expect(ok.stdout).toBe(renderViewerUnit(inputs));
    const rejected = call('/ok\nInjected=value');
    expect(rejected.status).toBe(1);
    expect(rejected.stdout).toBe('');
  });

  it.runIf(process.platform === 'linux' && existsSync(analyzer))(
    'validates generated unit syntax with the Linux user service analyzer',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'nexus-viewer-unit-'));
      try {
        const runtime = join(directory, 'runtime');
        await mkdir(runtime, { mode: 0o700 });
        const node = join(directory, 'node 100%$literal');
        await symlink(process.execPath, node);
        const unit = join(directory, 'nexus-viewer.service');
        await writeFile(unit, renderViewerUnit({ ...inputs, node }));
        const result = spawnSync(analyzer, ['--user', '--man=no', 'verify', unit], {
          encoding: 'utf8', timeout: 10_000,
          env: { ...process.env, LC_ALL: 'C', XDG_RUNTIME_DIR: runtime },
        });
        expect(result.status, result.stderr || result.error?.message).toBe(0);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    }, 15_000,
  );
});
