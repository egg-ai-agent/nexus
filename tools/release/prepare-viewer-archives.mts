import { constants } from 'node:fs';
import { copyFile, mkdir, opendir, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { maxDependencyLockBytes, readDebianMetadata, releaseDependencyLockSchema } from './preflight.mjs';
import { maxReleaseArtifacts, releaseArtifactName } from './verify.mjs';

class ArchiveError extends Error {}

/** Prepare a new archive directory from immutable build inputs in owner-controlled scratch space. */
export async function prepareViewerArchives(
  { source, output }: { source: string; output: string },
  readMetadata = readDebianMetadata,
) {
  const root = await realpath(source);
  const filenames: string[] = [];
  for await (const entry of await opendir(root)) {
    if (!entry.isFile() || !entry.name.endsWith('.deb')) {
      throw new ArchiveError('Download directory must contain only regular Debian archives');
    }
    filenames.push(entry.name);
    // Leave room for the dependency lock and SBOM in the release manifest.
    if (filenames.length > maxReleaseArtifacts - 2) throw new ArchiveError('Too many Debian archives for a release');
  }

  const inventory = new Map<string, { source: string; metadata: Awaited<ReturnType<typeof readDebianMetadata>> }>();
  for (const filename of filenames) {
    const path = join(root, filename);
    const metadata = await readMetadata(path).catch(() => {
      throw new ArchiveError('Cannot read an amd64 or architecture-independent Debian package identity');
    });
    const name = `${metadata.package}.deb`;
    if (!releaseArtifactName.safeParse(name).success) throw new ArchiveError('A Debian package has no safe release filename');
    if (inventory.has(name)) throw new ArchiveError(`Archive names must identify unique release packages: ${metadata.package}`);
    inventory.set(name, { source: path, metadata });
  }
  if (inventory.get('nexus-local-viewer.deb')?.metadata.architecture !== 'amd64') {
    throw new ArchiveError('The amd64 Nexus viewer archive is required');
  }

  const names = [...inventory.keys()].sort();
  const lock = releaseDependencyLockSchema.parse({
    schemaVersion: 1,
    archives: Object.fromEntries(names.map(name => [name, inventory.get(name)!.metadata])),
  });
  const lockBytes = Buffer.from(JSON.stringify(lock, null, 2) + '\n');
  if (lockBytes.length > maxDependencyLockBytes) throw new ArchiveError('Dependency lock exceeds the release byte limit');
  await mkdir(output, { mode: 0o700 });
  try {
    for (const name of names) await copyFile(inventory.get(name)!.source, join(output, name), constants.COPYFILE_EXCL);
    await writeFile(join(output, 'dependency-lock.json'), lockBytes, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    await rm(output, { recursive: true, force: true });
    throw error;
  }
  return { status: 'unsigned-viewer-archives-prepared', packages: names.length };
}

if (import.meta.main) {
  const [source, output] = process.argv.slice(2);
  if (!source || !output || process.argv.length !== 4) {
    console.error('Usage: npm run prepare:viewer-archives -- <download directory> <new artifact directory>');
    process.exitCode = 1;
  } else {
    try {
      console.log(JSON.stringify(await prepareViewerArchives({ source, output })));
    } catch (error) {
      console.error(error instanceof ArchiveError ? error.message : 'Cannot prepare the archive inventory. Check archive metadata and output access.');
      process.exitCode = 1;
    }
  }
}
