import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { mkdir, mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { inspectProvisioningInputs } from './preflight.mjs';

const exec = promisify(execFile);
type SignedPackage = Awaited<ReturnType<typeof inspectProvisioningInputs>>['packages'][number];

class PlanError extends Error {}

export function inspectAptActions(output: string, packages: readonly SignedPackage[], installedStatus = '') {
  const allowed = new Map(packages.map(entry => [entry.package, entry.version]));
  const changes: { package: string; version: string; previousVersion?: string }[] = [];
  const configured = new Set<string>();
  const installed = new Set<string>();
  for (const line of output.split(/\r?\n/)) {
    if (/^(?:Remv|Purg)\s/.test(line)) throw new PlanError('APT proposed removing a package');
    if (!/^(?:Inst|Conf)\s/.test(line)) continue;
    const action = line.match(/^(Inst|Conf)\s+([a-z0-9][a-z0-9+.-]+)(?::amd64)?\s+(?:\[([^\]\s]+)\]\s+)?\(([^\s)]+)[^)]*\)(?:\s.*)?$/);
    const operation = action?.[1];
    const name = action?.[2];
    const previousVersion = action?.[3];
    const version = action?.[4];
    if (!name || !version || allowed.get(name) !== version) {
      throw new PlanError('APT proposed an operation outside the signed package inventory');
    }

    if (operation === 'Inst') {
      if (installed.has(name)) throw new PlanError('APT returned duplicate installation operations');
      installed.add(name);
      changes.push(previousVersion ? { package: name, version, previousVersion } : { package: name, version });
    } else {
      if (configured.has(name)) throw new PlanError('APT returned duplicate configuration operations');
      configured.add(name);
    }
  }

  const unchanged = new Map<string, string>();
  for (const paragraph of installedStatus.split(/\r?\n\r?\n/)) {
    const field = (key: string) => paragraph.split(/\r?\n/)
      .find(line => line.startsWith(key + ': '))?.slice(key.length + 2);
    const name = field('Package');
    const version = field('Version');
    const architecture = field('Architecture');
    if (name && version && field('Status')?.endsWith(' ok installed')
      && (architecture === 'amd64' || architecture === 'all')) unchanged.set(name, version);
  }
  for (const entry of packages) {
    if (!installed.has(entry.package) && !configured.has(entry.package)
      && unchanged.get(entry.package) !== entry.version) {
      throw new PlanError('APT did not select the exact signed package inventory');
    }
  }

  return {
    changes,
    configure: [...configured],
    unchanged: packages.filter(entry => !installed.has(entry.package) && !configured.has(entry.package)).map(entry => entry.package),
  };
}

async function copyPackageStatus(source: string, destination: string) {
  const file = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = await file.stat();
    if (!before.isFile() || before.size > 32 * 1024 * 1024) throw new PlanError('Invalid package status snapshot');
    const buffer = Buffer.alloc(before.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const after = await file.stat();
    if (offset !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs) {
      throw new PlanError('Package status changed during snapshot');
    }
    const bytes = buffer.subarray(0, offset);
    await writeFile(destination, bytes, { flag: 'wx', mode: 0o600 });
    return bytes.toString('utf8');
  } finally {
    await file.close();
  }
}

/** Takes trusted, preflighted archives. No package-manager settings supplied by callers. */
export async function simulateOfflinePackages(packages: readonly SignedPackage[], packageStatus = '/var/lib/dpkg/status') {
  if (process.platform !== 'linux' || process.arch !== 'x64') throw new PlanError('APT simulation requires Linux amd64');
  const directory = await mkdtemp('/tmp/nexus-apt-plan-');
  try {
    const status = join(directory, 'status');
    const empty = join(directory, 'empty');
    const lists = join(directory, 'lists');
    const config = join(directory, 'apt.conf');
    const [installedStatus] = await Promise.all([copyPackageStatus(packageStatus, status), mkdir(empty), mkdir(lists)]);
    // The initial config disables subsequent reads of host apt.conf and config fragments.
    await writeFile(config, [
      `Dir::Etc "${directory}";`,
      'Dir::Etc::main "/dev/null";',
      `Dir::Etc::parts "${empty}";`,
      'Dir::Etc::sourcelist "/dev/null";',
      `Dir::Etc::sourceparts "${empty}";`,
      `Dir::State "${directory}";`,
      `Dir::State::status "${status}";`,
      `Dir::State::lists "${lists}";`,
      `Dir::Cache "${directory}";`,
      'Dir::Cache::pkgcache "";',
      'Dir::Cache::srcpkgcache "";',
      `Dir::Log "${directory}";`,
      'APT::Architecture "amd64";',
      'APT::Architectures { "amd64"; };',
    ].join('\n'));
    let output: string;
    try {
      ({ stdout: output } = await exec('/usr/bin/apt-get', [
        '--simulate', '--no-download', '--no-install-recommends', '--no-remove',
        'install', ...packages.map(entry => entry.path),
      ], {
        encoding: 'utf8', maxBuffer: 1024 * 1024, timeout: 30_000,
        env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', APT_CONFIG: config },
      }));
    } catch {
      throw new PlanError('APT could not resolve the signed bundle against the offline package snapshot');
    }
    return inspectAptActions(output, packages, installedStatus);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function planRelease(options: Parameters<typeof inspectProvisioningInputs>[0]) {
  const { report, packages } = await inspectProvisioningInputs(options);
  const plan = await simulateOfflinePackages(packages);
  return { ...report, status: 'offline-plan-checked', ...plan };
}

if (import.meta.main) {
  const [bundle, key, staging] = process.argv.slice(2);
  if (!bundle || !key || !staging || process.argv.length !== 5) {
    console.error('Usage: npm run plan:release -- <bundle directory> <trusted public key PEM> <existing staging directory>');
    process.exitCode = 1;
  } else {
    try {
      console.log(JSON.stringify(await planRelease({ bundle, key, staging })));
    } catch (error) {
      console.error(error instanceof PlanError ? error.message : 'Offline planning failed during bundle or host preflight.');
      process.exitCode = 1;
    }
  }
}
