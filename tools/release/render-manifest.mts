import { createHash } from 'node:crypto';
import { opendir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { maxDependencyLockBytes, releaseDependencyLockSchema } from './preflight.mjs';
import {
  fingerprintReleaseArtifact, maxReleaseArtifacts, readReleaseFile,
  releaseArtifactName, releaseManifestSchema, releaseVersion,
} from './verify.mjs';

const lockName = 'dependency-lock.json';
const sbomName = 'sbom.json';

class ManifestError extends Error {}

function decodeMetadata(bytes: Buffer, name: string): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new ManifestError(`${name} must be valid UTF-8 JSON`);
  }
}

export async function renderReleaseManifest(input: { directory: string; version: string }) {
  if (!releaseVersion.safeParse(input.version).success) throw new ManifestError('Invalid release version');
  const root = await realpath(input.directory);
  const inventory = new Set<string>();
  for await (const entry of await opendir(root)) {
    if (!entry.isFile() || !releaseArtifactName.safeParse(entry.name).success
      || (entry.name !== lockName && entry.name !== sbomName && !entry.name.endsWith('.deb'))) {
      throw new ManifestError('Artifact directory must contain only regular Debian archives, dependency-lock.json and sbom.json');
    }
    inventory.add(entry.name);
    if (inventory.size > maxReleaseArtifacts) throw new ManifestError('Too many release artifacts');
  }
  if (!inventory.delete(lockName) || !inventory.delete(sbomName) || !inventory.size) {
    throw new ManifestError('At least one Debian archive, the dependency lock and the SBOM are required');
  }

  const lockBytes = await readReleaseFile(join(root, lockName), maxDependencyLockBytes);
  const sbomBytes = await readReleaseFile(join(root, sbomName), 16 * 1024 * 1024);
  const lock = releaseDependencyLockSchema.safeParse(decodeMetadata(lockBytes, lockName));
  if (!lock.success) throw new ManifestError('Invalid dependency lock');
  const { archives } = lock.data;
  const packageNames = new Set(Object.values(archives).map(entry => entry.package));
  if (Object.keys(archives).length !== inventory.size || packageNames.size !== inventory.size
    || [...inventory].some(archive => !Object.hasOwn(archives, archive))) {
    throw new ManifestError('Dependency lock must identify each archive and package exactly once');
  }
  const sbom = decodeMetadata(sbomBytes, sbomName);
  if (!sbom || typeof sbom !== 'object' || Array.isArray(sbom)) throw new ManifestError('SBOM must be a JSON object');

  function metadata(name: string, role: 'dependency-lock' | 'sbom', bytes: Buffer) {
    return { name, role, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  }
  const metadataFiles = new Map([
    [lockName, metadata(lockName, 'dependency-lock', lockBytes)],
    [sbomName, metadata(sbomName, 'sbom', sbomBytes)],
  ]);
  const artifacts = [];
  for (const name of [...inventory, lockName, sbomName].sort()) {
    artifacts.push(metadataFiles.get(name) ?? { name, role: 'package', ...await fingerprintReleaseArtifact(join(root, name)) });
  }

  const manifest = releaseManifestSchema.parse({
    schemaVersion: 1,
    version: input.version,
    target: { os: 'ubuntu', release: '24.04', arch: 'amd64' },
    artifacts,
  });
  return JSON.stringify(manifest, null, 2) + '\n';
}

if (import.meta.main) {
  const [directory, version] = process.argv.slice(2);
  if (!directory || !version || process.argv.length !== 4) {
    console.error('Usage: npm run --silent render:release-manifest -- <artifact directory> <version>');
    process.exitCode = 1;
  } else {
    try {
      process.stdout.write(await renderReleaseManifest({ directory, version }));
    } catch (error) {
      console.error(error instanceof ManifestError ? error.message : 'Cannot render manifest. Check the artifact inventory and file access.');
      process.exitCode = 1;
    }
  }
}
