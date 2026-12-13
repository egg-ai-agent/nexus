import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prepareViewerPackage } from './build-viewer-deb.mjs';

const electron = 'node_modules/electron';
const sandbox = `${electron}/dist/chrome-sandbox`;
const epoch = 1_800_000_000;
const version = '0.1.0-ci1';
let scratch: string;
let repository: string;
let root: string;

async function source(path: string, content: string | Buffer, mode = 0o644) {
  const file = join(repository, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content, { mode });
}

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'nexus-viewer-package-'));
  repository = join(scratch, 'repository');
  root = join(scratch, 'root');
  const elf = Buffer.alloc(20);
  elf.writeUInt32BE(0x7f454c46);
  elf[4] = 2;
  elf[5] = 1;
  elf.writeUInt16LE(62, 18);
  for (const path of ['node/bin/node', `${electron}/dist/electron`, sandbox]) await source(path, elf, 0o755);
  await source(`${electron}/path.txt`, 'electron');
  for (const path of [
    `${electron}/LICENSE`, 'node/LICENSE', 'node_modules/zod/package.json',
    'apps/tv/package.json', 'apps/tv/dist/desktop.cjs',
    'dist/native-smoke/apps/tv/src/desktop/approved-library.mjs',
    'dist/native-smoke/apps/tv/src/desktop/json-frames.mjs',
    'dist/native-smoke/services/core/src/media.js',
    'dist/native-smoke/tools/desktop-supervisor.mjs', 'dist/native-smoke/tools/local-tv.mjs',
    'dist/native-smoke/tools/state-snapshot.mjs', 'apps/tv/.env.private',
  ]) await source(path, 'fixture');
});

afterEach(() => rm(scratch, { recursive: true, force: true }));

function assemble(overrides: { version?: string; epoch?: number } = {}) {
  return prepareViewerPackage({
    repository, root, version, epoch, node: join(repository, 'node/bin/node'),
    nodeLicense: join(repository, 'node/LICENSE'), ...overrides,
  });
}

describe('INST-01 / UPD-01 viewer package layout', () => {
  it('preserves runtime paths and sandbox mode without hooks or local configuration', async () => {
    await assemble();
    const payload = join(root, 'opt/nexus/viewer');
    expect((await readdir(root)).sort()).toEqual(['DEBIAN', 'opt']);
    expect(await readdir(join(root, 'DEBIAN'))).toEqual(['control']);
    expect(await readFile(join(root, 'DEBIAN/control'), 'utf8')).toContain(`Version: ${version}\nArchitecture: amd64\n`);
    expect(await readFile(join(payload, electron, 'path.txt'), 'utf8')).toBe('electron\n');
    expect(await readFile(join(payload, 'package.json'), 'utf8')).toBe('{"type":"module"}\n');
    expect((await lstat(join(payload, 'bin/node'))).mode & 0o7777).toBe(0o755);
    expect((await lstat(join(payload, sandbox))).mode & 0o7777).toBe(0o4755);
    expect((await lstat(join(payload, sandbox))).mtimeMs).toBe(epoch * 1000);
    expect((await lstat(join(payload, 'apps/tv/dist'))).mtimeMs).toBe(epoch * 1000);
    expect((await lstat(join(payload, 'dist/native-smoke/tools/local-tv.mjs'))).isFile()).toBe(true);
    await expect(lstat(join(payload, 'apps/tv/.env.private'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects invalid metadata before creating the package tree', async () => {
    await expect(assemble({ version: '1.2.3\nDepends: injected' })).rejects.toThrow(/Invalid package version/);
    await expect(assemble({ epoch: -1 })).rejects.toThrow(/Invalid package version/);
    await expect(lstat(root)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects non-amd64 runtime binaries', async () => {
    const path = `${electron}/dist/electron`;
    const elf = await readFile(join(repository, path));
    elf.writeUInt16LE(183, 18);
    await source(path, elf);
    await expect(assemble()).rejects.toThrow(/Expected executable Linux amd64 binaries/);
  });

  it('does not bundle symlinks from build outputs', async () => {
    await symlink(join(repository, 'apps/tv/.env.private'), join(repository, 'apps/tv/dist/private'));
    await expect(assemble()).rejects.toThrow(/unsupported file types/);
  });
});
