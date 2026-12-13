import { createHash, createPublicKey, verify } from 'node:crypto';
import { constants } from 'node:fs';
import { open, opendir, realpath } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { z } from 'zod';

const manifestName = 'manifest.json';
const signatureName = 'manifest.sig';
const maxArtifactBytes = 8 * 1024 ** 3;
export const maxReleaseArtifacts = 320;
export const releaseVersion = z.string().max(80).regex(/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?(?:\+[a-zA-Z0-9.-]+)?$/);
export const releaseArtifactName = z.string().regex(/^[a-z0-9][a-z0-9._+-]{0,127}$/).refine(name =>
  name !== manifestName && name !== signatureName && !name.includes('..'));
const artifact = z.object({
  name: releaseArtifactName,
  role: z.enum(['package', 'dependency-lock', 'sbom']),
  bytes: z.number().int().min(1).max(maxArtifactBytes),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict().refine(file => file.name.endsWith(file.role === 'package' ? '.deb' : '.json'));

export const releaseManifestSchema = z.object({
  schemaVersion: z.literal(1),
  version: releaseVersion,
  target: z.object({ os: z.literal('ubuntu'), release: z.literal('24.04'), arch: z.literal('amd64') }).strict(),
  artifacts: z.array(artifact).min(3).max(maxReleaseArtifacts),
}).strict().refine(({ artifacts }) => {
  const names = new Set(artifacts.map(file => file.name));
  return names.size === artifacts.length
    && artifacts.some(file => file.role === 'package')
    && artifacts.filter(file => file.role === 'dependency-lock').length === 1
    && artifacts.filter(file => file.role === 'sbom').length === 1;
});

class VerificationError extends Error {}

async function readStableFile<T>(path: string, read: (file: FileHandle, bytes: bigint) => Promise<T>): Promise<T> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = await file.stat({ bigint: true });
    if (!before.isFile()) throw new VerificationError('Expected a regular file');
    const result = await read(file, before.size);
    const after = await file.stat({ bigint: true });
    if (before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) {
      throw new VerificationError('A file changed during verification');
    }
    return result;
  } finally {
    await file.close();
  }
}

export function readReleaseFile(path: string, limit: number) {
  return readStableFile(path, async (file, bytes) => {
    if (bytes < 1n || bytes > BigInt(limit)) throw new VerificationError('Invalid metadata file size');
    const buffer = Buffer.alloc(Number(bytes));
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) throw new VerificationError('Incomplete metadata file');
      offset += bytesRead;
    }
    return buffer;
  });
}

export function fingerprintReleaseArtifact(path: string, expectedBytes?: number) {
  return readStableFile(path, async (file, initialBytes) => {
    if (initialBytes < 1n || initialBytes > BigInt(maxArtifactBytes)
      || (expectedBytes !== undefined && initialBytes !== BigInt(expectedBytes))) {
      throw new VerificationError('Incorrect artifact length');
    }
    const size = Number(initialBytes);
    const hash = createHash('sha256');
    let bytes = 0;
    for await (const chunk of file.createReadStream({ start: 0, end: size - 1, autoClose: false })) {
      hash.update(chunk);
      bytes += chunk.length;
    }
    if (bytes !== size) throw new VerificationError('Incomplete artifact');
    return { bytes, sha256: hash.digest('hex') };
  });
}

async function verifyArtifact(root: string, entry: z.output<typeof artifact>) {
  try {
    const actual = await fingerprintReleaseArtifact(join(root, entry.name), entry.bytes);
    if (actual.sha256 !== entry.sha256) throw new VerificationError('Incorrect artifact digest');
  } catch {
    throw new VerificationError(`Artifact failed verification: ${entry.name}`);
  }
}

export async function inspectReleaseBundle(bundle: string, trustedPublicKey: string) {
  const root = await realpath(bundle);
  const keyPath = await realpath(trustedPublicKey);
  const keyRelative = relative(root, keyPath);
  if (!keyRelative || (!isAbsolute(keyRelative) && keyRelative !== '..' && !keyRelative.startsWith(`..${sep}`))) {
    throw new VerificationError('Trust key must be supplied independently of the bundle');
  }

  const keyBytes = await readReleaseFile(keyPath, 4096);
  if (!keyBytes.toString('ascii').startsWith('-----BEGIN PUBLIC KEY-----')) {
    throw new VerificationError('Expected an Ed25519 public key in SPKI PEM format');
  }
  const key = createPublicKey({ key: keyBytes, format: 'pem', type: 'spki' });
  if (key.asymmetricKeyType !== 'ed25519') throw new VerificationError('Expected an Ed25519 trust key');
  const bytes = await readReleaseFile(join(root, manifestName), 128 * 1024);
  const signature = await readReleaseFile(join(root, signatureName), 64);
  if (signature.length !== 64 || !verify(null, bytes, key, signature)) {
    throw new VerificationError('Manifest signature is not valid for the trust key');
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new VerificationError('Signed manifest is not valid UTF-8 JSON');
  }
  const parsed = releaseManifestSchema.safeParse(decoded);
  if (!parsed.success) throw new VerificationError('Signed manifest has an invalid schema, target, or artifact list');
  const { artifacts } = parsed.data;
  const expected = new Set([manifestName, signatureName, ...artifacts.map(file => file.name)]);
  for await (const entry of await opendir(root)) {
    if (!expected.delete(entry.name) || !entry.isFile()) {
      throw new VerificationError('Bundle contents do not match the signed manifest or contain non-regular entries');
    }
  }
  if (expected.size) {
    throw new VerificationError('Bundle contents do not match the signed manifest');
  }
  for (const entry of artifacts) await verifyArtifact(root, entry);
  return {
    root,
    manifest: parsed.data,
    manifestDigest: createHash('sha256').update(bytes).digest('hex'),
    metadataBytes: bytes.length + signature.length,
    metadataFiles: [
      { name: manifestName, bytes: bytes.length },
      { name: signatureName, bytes: signature.length },
    ],
  };
}

export async function verifyReleaseBundle(bundle: string, trustedPublicKey: string) {
  const { manifest: { version, target, artifacts } } = await inspectReleaseBundle(bundle, trustedPublicKey);
  return { version, target, verifiedArtifacts: artifacts.length };
}

if (import.meta.main) {
  const [bundle, key] = process.argv.slice(2);
  if (!bundle || !key || process.argv.length !== 4) {
    console.error('Usage: npm run verify:release -- <bundle directory> <trusted public key PEM>');
    process.exitCode = 1;
  } else {
    try {
      console.log(JSON.stringify(await verifyReleaseBundle(bundle, key)));
    } catch (error) {
      console.error(error instanceof VerificationError ? error.message : 'Release verification failed (check bundle access and trust key format).');
      process.exitCode = 1;
    }
  }
}
