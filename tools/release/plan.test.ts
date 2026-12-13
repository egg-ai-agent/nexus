import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inspectAptActions, simulateOfflinePackages } from './plan.mjs';

const hostSupportsApt = process.platform === 'linux' && process.arch === 'x64'
  && existsSync('/usr/bin/dpkg-deb') && existsSync('/usr/bin/apt-get');
const base = { package: 'nexus-fixture-base', version: '1.0-1', architecture: 'amd64' as const, path: '/fixture/base.deb' };
const viewer = { package: 'nexus-fixture-viewer', version: '2.0-1', architecture: 'amd64' as const, path: '/fixture/viewer.deb' };

describe('INST-01 / UPD-01 offline dependency planning', () => {
  it('reports replacements and exact unchanged packages', () => {
    const status = [
      'Package: nexus-fixture-base', 'Status: install ok installed', 'Architecture: amd64', 'Version: 1.0-1', '',
    ].join('\n');
    expect(inspectAptActions([
      'Inst nexus-fixture-viewer:amd64 [1.1-1] (2.0-1 local-deb [amd64])',
      'Conf nexus-fixture-viewer (2.0-1 local-deb [amd64])',
    ].join('\n'), [base, viewer], status)).toEqual({
      changes: [{ package: viewer.package, version: viewer.version, previousVersion: '1.1-1' }],
      configure: [viewer.package],
      unchanged: [base.package],
    });
  });

  it('rejects removals, unknown installs/configurations, and replacement with an unsigned version', () => {
    expect(() => inspectAptActions('Remv nexus-fixture-base [1.0-1]', [base])).toThrow(/removing/);
    expect(() => inspectAptActions('Inst outside (1.0-1 unfamiliar [amd64])', [base])).toThrow(/outside the signed/);
    expect(() => inspectAptActions('Conf outside (1.0-1 unfamiliar [amd64])', [base])).toThrow(/outside the signed/);
    expect(() => inspectAptActions('Inst nexus-fixture-base (2.0-1 unfamiliar [amd64])', [base])).toThrow(/outside the signed/);
  });

  it('does not pass an APT no-op with an absent or wrong-version package', () => {
    expect(() => inspectAptActions('0 upgraded, 0 newly installed', [base])).toThrow(/exact signed package/);
    expect(() => inspectAptActions('', [base],
      'Package: nexus-fixture-base\nStatus: install ok installed\nVersion: 9.0-1\nArchitecture: amd64\n',
    )).toThrow(/exact signed package/);
  });

  it.runIf(hostSupportsApt)('solves a real local dependency in APT without modifying package status', async () => {
    const temporary = await mkdtemp(join(tmpdir(), 'nexus-apt-test-'));
    try {
      const status = join(temporary, 'status');
      await writeFile(status, '');
      async function build(entry: typeof base, depends?: string) {
        const source = join(temporary, entry.package);
        const control = join(source, 'DEBIAN');
        const archive = join(temporary, entry.package + '.deb');
        await mkdir(control, { recursive: true });
        await writeFile(join(control, 'control'), [
          'Package: ' + entry.package,
          'Version: ' + entry.version,
          'Architecture: amd64',
          'Maintainer: Nexus tests <fixture@example.invalid>',
          'Description: no-install dependency simulation fixture',
          ...(depends ? ['Depends: ' + depends] : []),
        ].join('\n') + '\n');
        execFileSync('/usr/bin/dpkg-deb', ['--build', source, archive]);
        return { ...entry, path: archive };
      }

      const viewerArchive = await build(viewer, 'nexus-fixture-base (= 1.0-1)');
      await expect(simulateOfflinePackages([viewerArchive], status)).rejects.toThrow(/could not resolve.*offline/);
      const baseArchive = await build(base);
      const result = await simulateOfflinePackages([viewerArchive, baseArchive], status);
      expect(result.changes).toHaveLength(2);
      expect(result.changes).toEqual(expect.arrayContaining([
        { package: base.package, version: base.version },
        { package: viewer.package, version: viewer.version },
      ]));
      expect(await readFile(status, 'utf8')).toBe('');
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });
});
