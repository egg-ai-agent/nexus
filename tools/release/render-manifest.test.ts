import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renderReleaseManifest } from './render-manifest.mjs';
import { stageRelease } from './stage.mjs';
import { verifyReleaseBundle } from './verify.mjs';

const version = '0.3.0-fixture';
const archives = {
  'tv.deb': { package: 'nexus-tv', version: '0.3.0-1', architecture: 'amd64' },
  'core.deb': { package: 'nexus-core', version: '0.3.0-1', architecture: 'amd64' },
};
let root: string;
let directory: string;

async function writeLock(value: object) {
  await writeFile(join(directory, 'dependency-lock.json'), JSON.stringify({ schemaVersion: 1, archives: value }));
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'nexus-manifest-'));
  directory = join(root, 'artifacts');
  await mkdir(directory);
  await writeFile(join(directory, 'tv.deb'), 'synthetic viewer package');
  await writeFile(join(directory, 'core.deb'), 'synthetic core package');
  await writeLock(archives);
  await writeFile(join(directory, 'sbom.json'), '{"bomFormat":"CycloneDX","components":[]}');
});

afterEach(() => rm(root, { recursive: true, force: true }));

describe('INST-01 / UPD-01 unsigned release manifest authoring', () => {
  it('emits byte-for-byte deterministic metadata without mutating the artifact directory', async () => {
    const before = await readdir(directory);
    const draft = await renderReleaseManifest({ directory, version });
    await utimes(join(directory, 'core.deb'), new Date(5000), new Date(10_000));
    expect(await renderReleaseManifest({ directory, version })).toBe(draft);
    expect(await readdir(directory)).toEqual(before);
    const parsed = JSON.parse(draft);
    expect(parsed.artifacts.map((file: { name: string }) => file.name)).toEqual([
      'core.deb', 'dependency-lock.json', 'sbom.json', 'tv.deb',
    ]);
    expect(parsed.artifacts[0]).toEqual({
      name: 'core.deb', role: 'package', bytes: Buffer.byteLength('synthetic core package'),
      sha256: createHash('sha256').update('synthetic core package').digest('hex'),
    });
    expect(draft).not.toContain(root);
  });

  it('round-trips the exact manifest bytes through verifier and staging', async () => {
    const draft = await renderReleaseManifest({ directory, version });
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const key = join(root, 'trusted.pem');
    const store = join(root, 'store');
    await mkdir(store, { mode: 0o700 });
    await writeFile(key, publicKey.export({ type: 'spki', format: 'pem' }));
    await writeFile(join(directory, 'manifest.json'), draft);
    await writeFile(join(directory, 'manifest.sig'), sign(null, Buffer.from(draft), privateKey));
    await expect(verifyReleaseBundle(directory, key)).resolves.toMatchObject({ version, verifiedArtifacts: 4 });
    await expect(stageRelease({ bundle: directory, key, store })).resolves.toMatchObject({ status: 'staged', version });
    await expect(renderReleaseManifest({ directory, version })).rejects.toThrow(/only regular Debian archives/);
  });

  it('rejects missing and duplicate package identities even with valid JSON', async () => {
    await writeLock({ 'tv.deb': archives['tv.deb'] });
    await expect(renderReleaseManifest({ directory, version })).rejects.toThrow(/exactly once/);
    await writeLock({ ...archives, 'core.deb': archives['tv.deb'] });
    await expect(renderReleaseManifest({ directory, version })).rejects.toThrow(/exactly once/);
  });

  it('refuses symlinked artifacts, unexpected files, and malformed metadata', async () => {
    const unexpected = join(directory, 'private.pem');
    await writeFile(unexpected, 'not a release artifact');
    await expect(renderReleaseManifest({ directory, version })).rejects.toThrow(/only regular Debian archives/);
    await rm(unexpected);
    await writeFile(join(directory, 'sbom.json'), '[]');
    await expect(renderReleaseManifest({ directory, version })).rejects.toThrow(/SBOM must be a JSON object/);
    await rm(join(directory, 'core.deb'));
    await symlink(join(directory, 'tv.deb'), join(directory, 'core.deb'));
    await expect(renderReleaseManifest({ directory, version })).rejects.toThrow(/only regular Debian archives/);
  });
});
