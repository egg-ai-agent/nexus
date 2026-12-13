import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openProgressStore } from '../../services/core/src/persistence/progress.js';
import { snapshotNexusState } from '../../services/core/src/persistence/snapshot.js';
import { stageRelease } from './stage.mjs';
import { inspectReleaseBundle } from './verify.mjs';

const supported = process.platform === 'linux' && process.arch === 'x64'
  && existsSync('/usr/bin/dpkg') && existsSync('/usr/bin/dpkg-deb');
const packageName = 'nexus-rehearsal-fixture';
const payloadPath = 'usr/share/nexus-rehearsal/state';
const mediaId = 'rollback-fixture';

it.runIf(supported)('INST-01 / UPD-01 rehearses signed fixture install, reapply and rollback in an isolated root', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'nexus-rollback-fixture-'));
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const store = join(workspace, 'store');
  const key = join(workspace, 'test-public.pem');
  const sandbox = join(workspace, 'installation-root');
  const admin = join(sandbox, 'var/lib/dpkg');
  const originalState = join(workspace, 'live.sqlite');
  const checkpoint = join(workspace, 'checkpoint.sqlite');
  const recoveredState = join(workspace, 'recovered.sqlite');

  try {
    await mkdir(store, { mode: 0o700 });
    await mkdir(admin, { recursive: true });
    for (const metadataDirectory of ['info', 'updates', 'triggers']) {
      await mkdir(join(admin, metadataDirectory));
    }
    await writeFile(join(admin, 'status'), '');
    await writeFile(key, publicKey.export({ type: 'spki', format: 'pem' }));

    async function buildRelease(version: string, marker: string) {
      const source = join(workspace, 'source-' + version);
      const control = join(source, 'DEBIAN');
      const output = join(workspace, 'delivery-' + version);
      const archive = join(output, 'fixture.deb');
      await mkdir(control, { recursive: true });
      await mkdir(join(source, 'usr/share/nexus-rehearsal'), { recursive: true });
      await mkdir(output);
      await writeFile(join(control, 'control'), [
        'Package: ' + packageName, 'Version: ' + version, 'Architecture: all',
        'Maintainer: Nexus tests <fixtures@example.invalid>', 'Description: data-only rollback fixture',
      ].join('\n') + '\n');
      await writeFile(join(source, payloadPath), marker);
      execFileSync('/usr/bin/dpkg-deb', ['--build', source, archive], { timeout: 10_000 });
      await writeFile(join(output, 'dependency-lock.json'), JSON.stringify({
        schemaVersion: 1, archives: { 'fixture.deb': { package: packageName, version, architecture: 'all' } },
      }));
      await writeFile(join(output, 'sbom.json'), '{}');
      const artifacts = [];
      for (const [name, role] of [
        ['fixture.deb', 'package'], ['dependency-lock.json', 'dependency-lock'], ['sbom.json', 'sbom'],
      ] as const) {
        const bytes = await readFile(join(output, name));
        artifacts.push({ name, role, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
      }
      const manifest = Buffer.from(JSON.stringify({
        schemaVersion: 1, version, target: { os: 'ubuntu', release: '24.04', arch: 'amd64' }, artifacts,
      }));
      await writeFile(join(output, 'manifest.json'), manifest);
      await writeFile(join(output, 'manifest.sig'), sign(null, manifest, privateKey));
      await stageRelease({ bundle: output, key, store });
      return join(store, 'release-' + version);
    }

    async function installFixture(bundle: string) {
      const release = await inspectReleaseBundle(bundle, key);
      const archive = release.manifest.artifacts.find(file => file.role === 'package');
      expect(archive?.name).toBe('fixture.deb');
      execFileSync('/usr/bin/dpkg', [
        `--root=${sandbox}`, `--admindir=${admin}`, '--force-not-root', '--no-triggers',
        '--install', join(release.root, 'fixture.deb'),
      ], { timeout: 10_000, env: { PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LC_ALL: 'C' } });
    }

    const previous = await buildRelease('1.0.0', 'healthy previous release');
    const candidate = await buildRelease('1.1.0', 'unhealthy candidate');
    await installFixture(previous);
    await installFixture(previous);
    expect(await readFile(join(sandbox, payloadPath), 'utf8')).toBe('healthy previous release');

    const state = openProgressStore(originalState);
    try {
      state.registerMedia({ mediaId, durationMs: 100_000 });
      state.saveProgress({ mediaId, positionMs: 15_000 });
      await snapshotNexusState(originalState, checkpoint);
      await installFixture(candidate);
      state.saveProgress({ mediaId, positionMs: 61_000 });
      expect(await readFile(join(sandbox, payloadPath), 'utf8')).toBe('unhealthy candidate');

      // Simulate the health gate rejecting the data-only candidate.
      await installFixture(previous);
      await snapshotNexusState(checkpoint, recoveredState);
      const recovered = openProgressStore(recoveredState);
      try {
        expect(recovered.readProgress(mediaId)?.positionMs).toBe(15_000);
        expect(state.readProgress(mediaId)?.positionMs).toBe(61_000);
      } finally {
        recovered.close();
      }

      expect(await readFile(join(sandbox, payloadPath), 'utf8')).toBe('healthy previous release');
      const installedVersion = execFileSync('/usr/bin/dpkg-query', [
        `--admindir=${admin}`, '--show', '--showformat=${Version}', packageName,
      ], { encoding: 'utf8', timeout: 5000 });
      expect(installedVersion).toBe('1.0.0');
    } finally {
      state.close();
    }
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}, 30_000);
