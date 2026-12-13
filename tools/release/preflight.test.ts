import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkProvisioningHost, preflightRelease, readDebianMetadata } from './preflight.mjs';

const host = {
  platform: 'linux', runtimeArch: 'x64', kernelArch: 'x86_64',
  osRelease: 'NAME="Ubuntu"\nID=ubuntu\nVERSION_ID="24.04"\n',
  kernelCommandLine: 'root=UUID=example ro quiet',
};
const metadata = { package: 'nexus-test', version: '0.1.0-1', architecture: 'amd64' } as const;
const archive = 'nexus-test.deb';
const keys = generateKeyPairSync('ed25519');
let temporary: string;
let bundle: string;
let key: string;

beforeEach(async () => {
  temporary = await mkdtemp(join(tmpdir(), 'nexus-preflight-'));
  bundle = join(temporary, 'bundle');
  key = join(temporary, 'trust.pem');
  await mkdir(bundle);
  await writeFile(key, keys.publicKey.export({ type: 'spki', format: 'pem' }));
});

afterEach(() => rm(temporary, { recursive: true, force: true }));

async function signFixture(archives: Record<string, unknown> = { [archive]: metadata }, packageBytes = Buffer.from('not a Debian archive')) {
  const inputs = [
    { name: archive, role: 'package', data: packageBytes },
    { name: 'dependencies.json', role: 'dependency-lock', data: Buffer.from(JSON.stringify({ schemaVersion: 1, archives })) },
    { name: 'sbom.json', role: 'sbom', data: Buffer.from('{}') },
  ];
  const manifest = Buffer.from(JSON.stringify({
    schemaVersion: 1, version: '0.1.0', target: { os: 'ubuntu', release: '24.04', arch: 'amd64' },
    artifacts: inputs.map(({ name, role, data }) => ({
      name, role, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex'),
    })),
  }));
  await Promise.all(inputs.map(({ name, data }) => writeFile(join(bundle, name), data)));
  await writeFile(join(bundle, 'manifest.json'), manifest);
  await writeFile(join(bundle, 'manifest.sig'), sign(null, manifest, keys.privateKey));
  return BigInt(manifest.length + 64 + inputs.reduce((size, entry) => size + entry.data.length, 0));
}

const probe = () => ({
  readHost: vi.fn(async () => host),
  readDebianMetadata: vi.fn(async () => metadata),
  readFreeBytes: vi.fn(async () => 1_000_000n),
});

describe('INST-01 / UPD-01 read-only preflight', () => {
  it('rejects wrong runtime/kernel architecture, OS ambiguity and a live boot', () => {
    expect(() => checkProvisioningHost(host)).not.toThrow();
    expect(() => checkProvisioningHost({ ...host, platform: 'darwin' })).toThrow(/Linux amd64/);
    expect(() => checkProvisioningHost({ ...host, kernelArch: 'aarch64' })).toThrow(/Linux amd64/);
    expect(() => checkProvisioningHost({ ...host, osRelease: host.osRelease + 'ID=debian\n' })).toThrow(/Ubuntu 24.04/);
    expect(() => checkProvisioningHost({ ...host, kernelCommandLine: 'quiet boot=casper ---' })).toThrow(/live Ubuntu/);
  });

  it('reports exact input staging bytes without authorizing installation', async () => {
    const bytes = await signFixture();
    const checks = probe();
    checks.readFreeBytes.mockResolvedValue(bytes);
    await expect(preflightRelease({ bundle, key, staging: temporary }, checks)).resolves.toMatchObject({
      status: 'input-checked', archivesChecked: 1, minimumStagingBytes: bytes.toString(), installationAuthorized: false,
    });
    expect(checks.readDebianMetadata).toHaveBeenCalledTimes(1);
  });

  it('fails before inspecting archives on staging shortages, tampering or lock mismatch', async () => {
    const bytes = await signFixture();
    const checks = probe();
    const options = { bundle, key, staging: temporary };
    checks.readFreeBytes.mockResolvedValueOnce(bytes - 1n);
    await expect(preflightRelease(options, checks)).rejects.toThrow(/Insufficient space/);
    await writeFile(join(bundle, archive), 'different bytes');
    await expect(preflightRelease(options, checks)).rejects.toThrow(/Artifact failed/);
    await signFixture({ 'extra.deb': metadata });
    await expect(preflightRelease(options, checks)).rejects.toThrow(/does not match the verified package inventory/);
    expect(checks.readDebianMetadata).not.toHaveBeenCalled();
  });

  it('rejects mismatched package metadata even when the archive hash is valid', async () => {
    await signFixture({ [archive]: { ...metadata, version: '0.1.0-2' } });
    await expect(preflightRelease({ bundle, key, staging: temporary }, probe())).rejects.toThrow(/Archive metadata failed/);
  });

  it.runIf(process.platform === 'linux' && process.arch === 'x64' && existsSync('/usr/bin/dpkg-deb'))(
    'checks real Debian metadata without installing the archive',
    async () => {
      const pkg = join(temporary, 'fixture-package');
      const control = join(pkg, 'DEBIAN');
      await mkdir(control, { recursive: true });
      await writeFile(join(control, 'control'), [
        'Package: nexus-test', 'Version: 0.1.0-1', 'Architecture: amd64',
        'Maintainer: Nexus tests <fixture@example.invalid>', 'Description: synthetic metadata test',
      ].join('\n') + '\n');
      const path = join(bundle, archive);
      execFileSync('/usr/bin/dpkg-deb', ['--build', pkg, path]);
      await signFixture({ [archive]: metadata }, await readFile(path));
      await expect(preflightRelease({ bundle, key, staging: temporary }, { ...probe(), readDebianMetadata }))
        .resolves.toMatchObject({ status: 'input-checked', archivesChecked: 1, installationAuthorized: false });
    },
  );
});
