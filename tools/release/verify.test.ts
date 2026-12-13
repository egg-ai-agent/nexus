import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyReleaseBundle } from './verify.mjs';

const keys = generateKeyPairSync('ed25519');
const files = [
  { name: 'nexus-test.deb', role: 'package', data: 'synthetic package bytes' },
  { name: 'dependencies.json', role: 'dependency-lock', data: '{}' },
  { name: 'sbom.json', role: 'sbom', data: '{"components":[]}' },
];
const example = {
  schemaVersion: 1, version: '0.1.0-dev.1',
  target: { os: 'ubuntu', release: '24.04', arch: 'amd64' },
  artifacts: files.map(({ name, role, data }) => ({
    name, role, bytes: Buffer.byteLength(data), sha256: createHash('sha256').update(data).digest('hex'),
  })),
};

let root: string;
let bundle: string;
let key: string;

async function writeManifest(document: object) {
  const bytes = Buffer.from(JSON.stringify(document, null, 2) + '\n');
  await writeFile(join(bundle, 'manifest.json'), bytes);
  await writeFile(join(bundle, 'manifest.sig'), sign(null, bytes, keys.privateKey));
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'nexus-release-'));
  bundle = join(root, 'bundle');
  key = join(root, 'trusted.pem');
  await mkdir(bundle);
  await writeFile(key, keys.publicKey.export({ type: 'spki', format: 'pem' }));
  await Promise.all(files.map(file => writeFile(join(bundle, file.name), file.data)));
  await writeManifest(example);
});

afterEach(() => rm(root, { recursive: true, force: true }));

describe('INST-01 / UPD-01 signed bundle preflight', () => {
  it('verifies an independently signed Ubuntu amd64 bundle', async () => {
    await expect(verifyReleaseBundle(bundle, key)).resolves.toEqual({
      version: example.version, target: example.target, verifiedArtifacts: 3,
    });
  });

  it('runs the CLI using the pinned Node runtime and exits nonzero on tampering', async () => {
    const script = fileURLToPath(new URL('./verify.mts', import.meta.url));
    const run = () => spawnSync(process.execPath, [script, bundle, key], { encoding: 'utf8', timeout: 5000 });
    const verified = run();
    expect(verified.status).toBe(0);
    expect(JSON.parse(verified.stdout)).toMatchObject({ verifiedArtifacts: 3 });
    await writeFile(join(bundle, 'manifest.sig'), Buffer.alloc(64));
    const refused = run();
    expect(refused.status).toBe(1);
    expect(refused.stderr).toMatch(/signature is not valid/);
  });

  it('rejects modified raw manifest bytes and a different public key', async () => {
    await writeFile(join(bundle, 'manifest.json'), JSON.stringify(example));
    await expect(verifyReleaseBundle(bundle, key)).rejects.toThrow(/signature is not valid/);
    await writeManifest(example);
    const different = generateKeyPairSync('ed25519').publicKey;
    await writeFile(key, different.export({ type: 'spki', format: 'pem' }));
    await expect(verifyReleaseBundle(bundle, key)).rejects.toThrow(/signature is not valid/);
  });

  it('rejects a trust key from inside the payload and a private key', async () => {
    const embedded = join(bundle, 'embedded.pem');
    await writeFile(embedded, keys.publicKey.export({ type: 'spki', format: 'pem' }));
    const outsideAlias = join(root, 'alias.pem');
    await symlink(embedded, outsideAlias);
    await expect(verifyReleaseBundle(bundle, outsideAlias)).rejects.toThrow(/independently/);
    await writeFile(key, keys.privateKey.export({ type: 'pkcs8', format: 'pem' }));
    await expect(verifyReleaseBundle(bundle, key)).rejects.toThrow(/public key/);
  });

  it('rejects signed wrong-platform, traversal and duplicate entries', async () => {
    const first = example.artifacts[0]!;
    for (const bad of [
      { ...example, target: { ...example.target, arch: 'arm64' } },
      { ...example, artifacts: [{ ...first, name: '../nexus-test.deb' }, ...example.artifacts.slice(1)] },
      { ...example, artifacts: [...example.artifacts, first] },
      { ...example, artifacts: example.artifacts.filter(file => file.role !== 'sbom') },
    ]) {
      await writeManifest(bad);
      await expect(verifyReleaseBundle(bundle, key)).rejects.toThrow(/invalid schema, target, or artifact list/);
    }
  });

  it('rejects a same-size modified package or an incorrect length', async () => {
    const first = files[0]!;
    await writeFile(join(bundle, first.name), 'x'.repeat(first.data.length));
    await expect(verifyReleaseBundle(bundle, key)).rejects.toThrow(/Artifact failed verification/);
    await writeFile(join(bundle, first.name), 'wrong size');
    await expect(verifyReleaseBundle(bundle, key)).rejects.toThrow(/Artifact failed verification/);
  });

  it('rejects missing files, extra files and symlinks even when the destination matches', async () => {
    const first = files[0]!;
    const original = join(root, first.name);
    const entry = join(bundle, first.name);
    await rename(entry, original);
    await expect(verifyReleaseBundle(bundle, key)).rejects.toThrow(/Bundle contents/);
    await symlink(original, entry);
    await expect(verifyReleaseBundle(bundle, key)).rejects.toThrow(/non-regular entries/);
    await rm(entry);
    await rename(original, entry);
    await writeFile(join(bundle, 'unexpected.deb'), 'not signed');
    await expect(verifyReleaseBundle(bundle, key)).rejects.toThrow(/Bundle contents/);
  });
});
