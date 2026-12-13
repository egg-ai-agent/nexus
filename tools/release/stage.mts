import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, realpath, rename, rm, rmdir } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { inspectReleaseBundle } from './verify.mjs';

class StagingError extends Error {}

function hasCode(error: unknown, code: string) {
  return error instanceof Error && 'code' in error && error.code === code;
}

async function syncDirectory(path: string) {
  const directory = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
}

async function copyVerifiedSize(source: string, destination: string, expectedBytes: number) {
  const input = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = await input.stat({ bigint: true });
    if (!before.isFile() || before.size !== BigInt(expectedBytes)) throw new StagingError('Bundle changed before staging');
    const output = await open(destination, 'wx', 0o600);
    try {
      const buffer = Buffer.alloc(Math.min(256 * 1024, expectedBytes));
      let offset = 0;
      while (offset < expectedBytes) {
        const { bytesRead } = await input.read(buffer, 0, Math.min(buffer.length, expectedBytes - offset), offset);
        if (!bytesRead) throw new StagingError('Bundle ended before the verified size');
        let written = 0;
        while (written < bytesRead) {
          const { bytesWritten } = await output.write(buffer, written, bytesRead - written, offset + written);
          if (!bytesWritten) throw new StagingError('Staged copy could not be written');
          written += bytesWritten;
        }
        offset += bytesRead;
      }
      const after = await input.stat({ bigint: true });
      if (before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) {
        throw new StagingError('Bundle changed during staging');
      }
      await output.sync();
    } finally {
      await output.close();
    }
  } finally {
    await input.close();
  }
}

export async function stageRelease(
  { bundle, key, store }: { bundle: string; key: string; store: string },
) {
  const storeInfo = await lstat(store);
  if (!storeInfo.isDirectory() || storeInfo.uid !== process.getuid?.() || (storeInfo.mode & 0o077) !== 0) {
    throw new StagingError('Staging store must be an existing owner-only directory');
  }

  const destinationRoot = await realpath(store);
  const source = await inspectReleaseBundle(bundle, key);
  const storeRelative = relative(source.root, destinationRoot);
  if (!storeRelative || (!isAbsolute(storeRelative) && storeRelative !== '..' && !storeRelative.startsWith(`..${sep}`))) {
    throw new StagingError('Staging store must not be inside the delivery bundle');
  }
  const version = source.manifest.version;
  const directory = join(destinationRoot, `release-${version}`);
  const lock = join(destinationRoot, `.lock-${version}`);
  try {
    await mkdir(lock, { mode: 0o700 });
  } catch (error) {
    if (hasCode(error, 'EEXIST')) throw new StagingError('A staging lock already exists for this version');
    throw error;
  }

  let working: string | undefined;
  try {
    const existing = await lstat(directory).catch((error: unknown) => {
      if (hasCode(error, 'ENOENT')) return undefined;
      throw error;
    });
    if (existing) {
      if (!existing.isDirectory() || existing.uid !== storeInfo.uid || (existing.mode & 0o077) !== 0) {
        throw new StagingError('Existing staged version is not an owner-only directory');
      }
      const inspected = await inspectReleaseBundle(directory, key);
      if (inspected.manifestDigest !== source.manifestDigest) throw new StagingError('A different bundle already occupies this version');
      return { status: 'already-staged', version, manifestSha256: inspected.manifestDigest, installationAuthorized: false };
    }

    working = await mkdtemp(join(destinationRoot, '.incoming-'));
    for (const file of [...source.metadataFiles, ...source.manifest.artifacts]) {
      await copyVerifiedSize(join(source.root, file.name), join(working, file.name), file.bytes);
    }
    const inspected = await inspectReleaseBundle(working, key);
    if (inspected.manifestDigest !== source.manifestDigest) throw new StagingError('Staged manifest differs from the delivery manifest');
    await syncDirectory(working);
    await rename(working, directory);
    working = undefined;
    await syncDirectory(destinationRoot);
    return { status: 'staged', version, manifestSha256: inspected.manifestDigest, installationAuthorized: false };
  } finally {
    try {
      if (working) await rm(working, { recursive: true, force: true });
    } finally {
      await rmdir(lock);
    }
  }
}

if (import.meta.main) {
  const [bundle, key, store] = process.argv.slice(2);
  if (!bundle || !key || !store || process.argv.length !== 5) {
    console.error('Usage: npm run stage:release -- <bundle directory> <trusted public key PEM> <existing owner-only store>');
    process.exitCode = 1;
  } else {
    try {
      console.log(JSON.stringify(await stageRelease({ bundle, key, store })));
    } catch (error) {
      console.error(error instanceof StagingError ? error.message : 'Release staging failed. Check bundle integrity, trust key and store permissions.');
      process.exitCode = 1;
    }
  }
}
