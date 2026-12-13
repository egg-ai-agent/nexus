import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stageRelease } from './stage.mjs';
import { verifyReleaseBundle } from './verify.mjs';

vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return { ...fs, rename: vi.fn(fs.rename) };
});

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const version = '0.2.0-stage.1';
let root: string;
let bundle: string;
let store: string;
let key: string;

async function writeBundle(packageBytes: string) {
  const files = [
    { name: 'nexus-test.deb', role: 'package', data: packageBytes },
    { name: 'dependency-lock.json', role: 'dependency-lock', data: '{}' },
    { name: 'sbom.json', role: 'sbom', data: '{}' },
  ];
  const manifest = Buffer.from(JSON.stringify({
    schemaVersion: 1,
    version,
    target: { os: 'ubuntu', release: '24.04', arch: 'amd64' },
    artifacts: files.map(({ name, role, data }) => ({
      name, role, bytes: Buffer.byteLength(data), sha256: createHash('sha256').update(data).digest('hex'),
    })),
  }));
  for (const file of files) await writeFile(join(bundle, file.name), file.data);
  await writeFile(join(bundle, 'manifest.json'), manifest);
  await writeFile(join(bundle, 'manifest.sig'), sign(null, manifest, privateKey));
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'nexus-stage-test-'));
  bundle = join(root, 'bundle');
  store = join(root, 'store');
  key = join(root, 'trusted.pem');
  await mkdir(bundle);
  await mkdir(store, { mode: 0o700 });
  await writeFile(key, publicKey.export({ type: 'spki', format: 'pem' }));
  await writeBundle('versioned fixture');
});

afterEach(() => rm(root, { recursive: true, force: true }));

describe('INST-01 / UPD-01 verified release staging', () => {
  it('publishes a private and independent copy and treats identical reapply as a no-op', async () => {
    const payload = 'a'.repeat(256 * 1024 + 31) + 'b'.repeat(256 * 1024 + 7);
    await writeBundle(payload);
    const options = { bundle, key, store };
    const result = await stageRelease(options);
    const published = join(store, `release-${version}`);
    expect(result).toMatchObject({ status: 'staged', version, installationAuthorized: false });
    expect((await lstat(published)).mode & 0o777).toBe(0o700);
    expect((await lstat(join(published, 'nexus-test.deb'))).mode & 0o777).toBe(0o600);
    expect(await stageRelease(options)).toEqual({ ...result, status: 'already-staged' });

    await writeFile(join(bundle, 'nexus-test.deb'), 'delivery was modified');
    await expect(verifyReleaseBundle(published, key)).resolves.toMatchObject({ version, verifiedArtifacts: 3 });
    expect(await readFile(join(published, 'nexus-test.deb'), 'utf8')).toBe(payload);
    expect(await readdir(store)).toEqual([`release-${version}`]);
  });

  it('rejects a distinct signed bundle of the same version without replacing the staged bytes', async () => {
    const options = { bundle, key, store };
    await stageRelease(options);
    await writeBundle('different signed bytes');
    await expect(stageRelease(options)).rejects.toThrow(/different bundle already occupies/);
    expect(await readFile(join(store, `release-${version}`, 'nexus-test.deb'), 'utf8')).toBe('versioned fixture');
  });

  it('fails closed on a damaged existing staged release', async () => {
    const options = { bundle, key, store };
    await stageRelease(options);
    const artifact = join(store, `release-${version}`, 'nexus-test.deb');
    await writeFile(artifact, 'damaged stored copy');
    await expect(stageRelease(options)).rejects.toThrow(/Artifact failed verification/);
    expect(await readFile(artifact, 'utf8')).toBe('damaged stored copy');
  });

  it('clears its scratch and lock after publication fails, and allows a safe retry', async () => {
    const options = { bundle, key, store };
    vi.mocked(rename).mockRejectedValueOnce(new Error('simulated publication failure'));
    await expect(stageRelease(options)).rejects.toThrow(/publication failure/);
    expect(await readdir(store)).toEqual([]);
    await expect(stageRelease(options)).resolves.toMatchObject({ status: 'staged' });
  });

  it('serializes same-version staging and leaves existing locks alone', async () => {
    const options = { bundle, key, store };
    const calls = await Promise.allSettled([stageRelease(options), stageRelease(options)]);
    expect(calls.filter(call => call.status === 'fulfilled' && call.value.status === 'staged')).toHaveLength(1);
    for (const call of calls) {
      if (call.status === 'rejected') expect(call.reason.message).toMatch(/staging lock already exists/);
    }
    const lock = join(store, `.lock-${version}`);
    await mkdir(lock);
    await expect(stageRelease(options)).rejects.toThrow(/staging lock already exists/);
    expect((await lstat(lock)).isDirectory()).toBe(true);
    expect(await readdir(store)).toHaveLength(2);
  });

  it('refuses shared and symlinked stores and never replaces a symlinked release destination', async () => {
    const shared = join(root, 'shared');
    const alias = join(root, 'alias');
    await mkdir(shared, { mode: 0o755 });
    await symlink(store, alias);
    await expect(stageRelease({ bundle, key, store: shared })).rejects.toThrow(/owner-only directory/);
    await expect(stageRelease({ bundle, key, store: alias })).rejects.toThrow(/owner-only directory/);
    await symlink(bundle, join(store, `release-${version}`));
    await expect(stageRelease({ bundle, key, store })).rejects.toThrow(/Existing staged version/);
  });
});
