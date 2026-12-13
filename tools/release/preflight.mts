import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, stat, statfs } from 'node:fs/promises';
import { machine } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { inspectReleaseBundle } from './verify.mjs';

const exec = promisify(execFile);
export const maxDependencyLockBytes = 128 * 1024;
const packageMetadata = z.object({
  package: z.string().regex(/^[a-z0-9][a-z0-9+.-]{1,127}$/),
  version: z.string().regex(/^(?:[0-9]+:)?[0-9][a-zA-Z0-9.+~:-]{0,126}$/),
  architecture: z.enum(['amd64', 'all']),
}).strict();
export const releaseDependencyLockSchema = z.object({
  schemaVersion: z.literal(1),
  archives: z.record(z.string(), packageMetadata),
}).strict();

type PackageMetadata = z.output<typeof packageMetadata>;
type Host = {
  platform: string;
  runtimeArch: string;
  kernelArch: string;
  osRelease: string;
  kernelCommandLine: string;
};
type Reader = (path: string) => Promise<PackageMetadata>;

class PreflightError extends Error {}

function osValue(text: string, key: 'ID' | 'VERSION_ID') {
  const entries = text.split(/\r?\n/).filter(line => line.startsWith(`${key}=`));
  if (entries.length !== 1) return undefined;
  const value = entries[0]?.slice(key.length + 1);
  return value?.match(/^(?:"([a-z0-9.]+)"|'([a-z0-9.]+)'|([a-z0-9.]+))$/)?.slice(1).find(Boolean);
}

export function checkProvisioningHost(host: Host) {
  if (host.platform !== 'linux' || host.runtimeArch !== 'x64' || host.kernelArch !== 'x86_64') {
    throw new PreflightError('Provisioning preflight requires Linux amd64');
  }
  if (osValue(host.osRelease, 'ID') !== 'ubuntu' || osValue(host.osRelease, 'VERSION_ID') !== '24.04') {
    throw new PreflightError('Provisioning preflight requires Ubuntu 24.04');
  }
  if (host.kernelCommandLine.split(/\s+/).includes('boot=casper')) {
    throw new PreflightError('Provisioning preflight is unavailable in a live Ubuntu session');
  }
}

async function readBounded(path: string, maxBytes: number, noFollow = true) {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (noFollow ? constants.O_NOFOLLOW : 0));
  try {
    if (!(await file.stat()).isFile()) throw new PreflightError('Expected a regular metadata file');
    const buffer = Buffer.alloc(maxBytes + 1);
    let count = 0;
    while (count < buffer.length) {
      const { bytesRead } = await file.read(buffer, count, buffer.length - count, null);
      if (bytesRead === 0) return buffer.subarray(0, count);
      count += bytesRead;
    }
    throw new PreflightError('Metadata file exceeds the permitted size');
  } finally {
    await file.close();
  }
}

async function readHost(): Promise<Host> {
  const { platform, arch: runtimeArch } = process;
  const kernelArch = machine();
  if (platform !== 'linux' || runtimeArch !== 'x64' || kernelArch !== 'x86_64') {
    return { platform, runtimeArch, kernelArch, osRelease: '', kernelCommandLine: '' };
  }
  const [release, boot] = await Promise.all([
    readBounded('/etc/os-release', 16_384, false),
    readBounded('/proc/cmdline', 16_384),
  ]);
  return { platform, runtimeArch, kernelArch, osRelease: release.toString('utf8'), kernelCommandLine: boot.toString('utf8') };
}

export async function readDebianMetadata(archive: string): Promise<PackageMetadata> {
  const { stdout } = await exec('/usr/bin/dpkg-deb', [
    '--show', '--showformat=${Package}\t${Version}\t${Architecture}\n', archive,
  ], { encoding: 'utf8', maxBuffer: 4096, timeout: 5000, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } });
  const fields = stdout.trimEnd().split('\t');
  if (fields.length !== 3) throw new PreflightError('Invalid Debian metadata record');
  const [name, version, architecture] = fields;
  return packageMetadata.parse({ package: name, version, architecture });
}

const runtime = {
  readHost,
  readDebianMetadata,
  async readFreeBytes(path: string) {
    if (!(await stat(path)).isDirectory()) throw new PreflightError('Staging path must be an existing directory');
    const fs = await statfs(path, { bigint: true });
    return fs.bavail * fs.bsize;
  },
};

export async function inspectProvisioningInputs(
  options: { bundle: string; key: string; staging: string },
  probes: { readHost: () => Promise<Host>; readDebianMetadata: Reader; readFreeBytes: (path: string) => Promise<bigint> } = runtime,
) {
  checkProvisioningHost(await probes.readHost());
  const { root, manifest, metadataBytes } = await inspectReleaseBundle(options.bundle, options.key);
  const required = manifest.artifacts.reduce((total, file) => total + BigInt(file.bytes), BigInt(metadataBytes));
  const available = await probes.readFreeBytes(options.staging);
  if (available < required) throw new PreflightError('Insufficient space for signed artifacts in staging');

  const lockFile = manifest.artifacts.find(file => file.role === 'dependency-lock')!;
  const lockBytes = await readBounded(join(root, lockFile.name), maxDependencyLockBytes);
  if (lockBytes.length !== lockFile.bytes || createHash('sha256').update(lockBytes).digest('hex') !== lockFile.sha256) {
    throw new PreflightError('Verified dependency lock changed before preflight');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(lockBytes));
  } catch {
    throw new PreflightError('Invalid dependency lock');
  }
  const result = releaseDependencyLockSchema.safeParse(parsed);
  if (!result.success) throw new PreflightError('Invalid dependency lock');
  const { archives } = result.data;
  const packages = manifest.artifacts.filter(file => file.role === 'package');
  if (Object.keys(archives).length !== packages.length || packages.some(file => !Object.hasOwn(archives, file.name))) {
    throw new PreflightError('Dependency lock does not match the verified package inventory');
  }

  const names = new Set<string>();
  for (const archive of packages) {
    const expected = archives[archive.name]!;
    if (names.has(expected.package)) throw new PreflightError('Dependency lock contains multiple archives for one package');
    names.add(expected.package);
    try {
      const metadata = await probes.readDebianMetadata(join(root, archive.name));
      if (metadata.package !== expected.package || metadata.architecture !== expected.architecture || metadata.version !== expected.version) {
        throw new Error('Package metadata mismatch');
      }
    } catch {
      throw new PreflightError(`Archive metadata failed verification: ${archive.name}`);
    }
  }

  const report = {
    status: 'input-checked',
    version: manifest.version,
    target: manifest.target,
    archivesChecked: packages.length,
    minimumStagingBytes: required.toString(),
    availableStagingBytes: available.toString(),
    installationAuthorized: false,
  };
  return {
    report,
    packages: packages.map(archive => ({ path: join(root, archive.name), ...archives[archive.name]! })),
  };
}

export async function preflightRelease(
  options: Parameters<typeof inspectProvisioningInputs>[0],
  probes?: Parameters<typeof inspectProvisioningInputs>[1],
) {
  return (await inspectProvisioningInputs(options, probes)).report;
}

if (import.meta.main) {
  const [bundle, key, staging] = process.argv.slice(2);
  if (!bundle || !key || !staging || process.argv.length !== 5) {
    console.error('Usage: npm run preflight:release -- <bundle directory> <trusted public key PEM> <existing staging directory>');
    process.exitCode = 1;
  } else {
    try {
      console.log(JSON.stringify(await preflightRelease({ bundle, key, staging })));
    } catch (error) {
      console.error(error instanceof PreflightError ? error.message : 'Provisioning preflight failed. Check the signed bundle and local host inputs.');
      process.exitCode = 1;
    }
  }
}
