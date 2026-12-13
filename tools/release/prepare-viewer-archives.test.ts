import { generateKeyPairSync, sign } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prepareViewerArchives } from './prepare-viewer-archives.mjs';
import { renderReleaseManifest } from './render-manifest.mjs';
import { verifyReleaseBundle } from './verify.mjs';

const viewer = { package: 'nexus-local-viewer', version: '0.1.0-ci1', architecture: 'amd64' } as const;
const dependency = { package: 'viewer-test-dependency', version: '2:1.0~rc1', architecture: 'all' } as const;
const rawDependency = 'viewer-test-dependency_2%3a1.0~rc1_all.deb';
let root: string;
let source: string;
let output: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'nexus-archive-lock-'));
  source = join(root, 'downloads');
  output = join(root, 'artifacts');
  await mkdir(source);
  await writeFile(join(source, rawDependency), JSON.stringify(dependency));
  await writeFile(join(source, 'seed.deb'), JSON.stringify(viewer));
});

afterEach(() => rm(root, { recursive: true, force: true }));

async function readFixtureMetadata(path: string): Promise<typeof viewer | typeof dependency> {
  return JSON.parse(await readFile(path, 'utf8'));
}

describe('INST-01 / UPD-01 offline archive inventory', () => {
  it('uses package names and preserves the actual versions and bytes', async () => {
    await expect(prepareViewerArchives({ source, output }, readFixtureMetadata)).resolves.toMatchObject({ packages: 2 });
    const lock = await readFile(join(output, 'dependency-lock.json'), 'utf8');
    expect(Object.keys(JSON.parse(lock).archives)).toEqual(['nexus-local-viewer.deb', 'viewer-test-dependency.deb']);
    expect(JSON.parse(lock)).toEqual({
      schemaVersion: 1, archives: { 'nexus-local-viewer.deb': viewer, 'viewer-test-dependency.deb': dependency },
    });
    expect(await readFile(join(output, 'viewer-test-dependency.deb'), 'utf8')).toBe(await readFile(join(source, rawDependency), 'utf8'));
    expect((await readdir(source)).sort()).toEqual(['seed.deb', rawDependency]);
    const repeat = join(root, 'repeat');
    await prepareViewerArchives({ source, output: repeat }, readFixtureMetadata);
    expect(await readFile(join(repeat, 'dependency-lock.json'), 'utf8')).toBe(lock);
    await expect(prepareViewerArchives({ source, output }, readFixtureMetadata)).rejects.toMatchObject({ code: 'EEXIST' });
    expect(await readFile(join(output, 'dependency-lock.json'), 'utf8')).toBe(lock);
  });

  it('rejects duplicate identities before writing an inventory', async () => {
    await writeFile(join(source, 'another-viewer.deb'), JSON.stringify({ ...viewer, version: '0.1.0-ci2' }));
    await expect(prepareViewerArchives({ source, output }, readFixtureMetadata)).rejects.toThrow(/unique release packages/);
    await expect(lstat(output)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('prepares, authors and verifies an inventory with the observed Noble package count', async () => {
    for (let index = 0; index < 266; index++) {
      const pkg = { ...dependency, package: `noble-fixture-${index}` };
      await writeFile(join(source, `${pkg.package}.deb`), JSON.stringify(pkg));
    }
    await expect(prepareViewerArchives({ source, output }, readFixtureMetadata)).resolves.toMatchObject({ packages: 268 });
    // This placeholder SBOM and key are for the manifest envelope test only.
    await writeFile(join(output, 'sbom.json'), '{}');
    const manifest = await renderReleaseManifest({ directory: output, version: viewer.version });
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const trust = join(root, 'trusted.pem');
    await writeFile(trust, publicKey.export({ type: 'spki', format: 'pem' }));
    await writeFile(join(output, 'manifest.json'), manifest);
    await writeFile(join(output, 'manifest.sig'), sign(null, Buffer.from(manifest), privateKey));
    await expect(verifyReleaseBundle(output, trust)).resolves.toMatchObject({ verifiedArtifacts: 270 });
  });

  it('rejects archive links and inventories without the viewer', async () => {
    const seed = join(source, 'seed.deb');
    await rm(seed);
    await expect(prepareViewerArchives({ source, output }, readFixtureMetadata)).rejects.toThrow(/amd64 Nexus viewer archive is required/);
    await symlink(join(source, rawDependency), seed);
    await expect(prepareViewerArchives({ source, output }, readFixtureMetadata)).rejects.toThrow(/only regular Debian archives/);
    await expect(lstat(output)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
