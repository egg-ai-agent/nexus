import { execFile } from 'node:child_process';
import { chmod, copyFile, link, lstat, mkdir, mkdtemp, open, opendir, readFile, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const packageName = 'nexus-local-viewer';
const dependencies = [
  'libasound2t64', 'libatomic1', 'libatk-bridge2.0-0t64', 'libc6',
  'libcups2t64', 'libdrm2', 'libgbm1', 'libgcc-s1', 'libgtk-3-0t64',
  'libnss3', 'libstdc++6', 'libx11-xcb1', 'libxkbcommon0', 'libxss1', 'mpv',
];
const payloadPaths = [
  'apps/tv/package.json',
  'apps/tv/dist',
  'dist/native-smoke/apps/tv/src/desktop/approved-library.mjs',
  'dist/native-smoke/apps/tv/src/desktop/json-frames.mjs',
  'dist/native-smoke/services/core',
  'dist/native-smoke/tools/desktop-supervisor.mjs',
  'dist/native-smoke/tools/local-tv.mjs',
  'dist/native-smoke/tools/state-snapshot.mjs',
  'node_modules/electron/LICENSE',
  'node_modules/electron/dist',
  'node_modules/zod',
];
const sandboxPath = 'node_modules/electron/dist/chrome-sandbox';

function checkVersionAndEpoch(version: string, epoch: number) {
  if (version.length > 80 || !/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.+-]+)?$/.test(version)
    || !Number.isSafeInteger(epoch) || epoch < 0 || epoch > 0xffffffff) {
    throw new Error('Invalid package version or source timestamp');
  }
}

async function names(path: string) {
  const entries: string[] = [];
  for await (const entry of await opendir(path)) entries.push(entry.name);
  return entries.sort();
}

async function copyPayload(source: string, destination: string) {
  const info = await lstat(source);
  if (info.isDirectory()) {
    await mkdir(destination);
    for (const name of await names(source)) await copyPayload(join(source, name), join(destination, name));
  } else if (info.isFile()) {
    await copyFile(source, destination);
    await chmod(destination, info.mode & 0o111 ? 0o755 : 0o644);
  } else {
    throw new Error('Viewer payload contains unsupported file types');
  }
}

async function normalizeDirectory(path: string, epoch: number) {
  for (const name of await names(path)) {
    const entry = join(path, name);
    if ((await lstat(entry)).isDirectory()) await normalizeDirectory(entry, epoch);
    else await utimes(entry, epoch, epoch);
  }
  await chmod(path, 0o755);
  await utimes(path, epoch, epoch);
}

async function checkAmd64Executable(path: string) {
  const info = await lstat(path);
  if (info.isFile() && (info.mode & 0o111) !== 0) {
    const file = await open(path, 'r');
    try {
      const header = Buffer.alloc(20);
      const { bytesRead } = await file.read(header, 0, header.length, 0);
      if (bytesRead === header.length && header.readUInt32BE(0) === 0x7f454c46
        && header[4] === 2 && header[5] === 1 && header.readUInt16LE(18) === 62) return;
    } finally {
      await file.close();
    }
  }
  throw new Error('Expected executable Linux amd64 binaries');
}

async function writeMetadata(path: string, content: string) {
  await writeFile(path, content, { flag: 'wx', mode: 0o644 });
  await chmod(path, 0o644);
}

/** Assemble into a new directory under a caller-owned scratch directory. */
export async function prepareViewerPackage(options: {
  repository: string; node: string; nodeLicense: string; root: string; version: string; epoch: number;
}) {
  const { repository, node, nodeLicense, root, version, epoch } = options;
  checkVersionAndEpoch(version, epoch);
  const payload = join(root, 'opt/nexus/viewer');
  const control = join(root, 'DEBIAN');
  const electron = 'node_modules/electron';
  if ((await readFile(join(repository, electron, 'path.txt'), 'utf8')).trim() !== 'electron') {
    throw new Error('Expected a built Linux Electron distribution');
  }
  await mkdir(root);
  await mkdir(payload, { recursive: true });
  await mkdir(control);
  for (const path of payloadPaths) {
    const destination = join(payload, path);
    await mkdir(dirname(destination), { recursive: true });
    await copyPayload(join(repository, path), destination);
  }
  await checkAmd64Executable(join(payload, electron, 'dist/electron'));
  await checkAmd64Executable(join(payload, sandboxPath));
  await mkdir(join(payload, 'bin'));
  await copyPayload(node, join(payload, 'bin/node'));
  await checkAmd64Executable(join(payload, 'bin/node'));
  await copyPayload(nodeLicense, join(payload, 'bin/NODE-LICENSE'));
  await writeMetadata(join(payload, electron, 'path.txt'), 'electron\n');
  await writeMetadata(join(payload, 'package.json'), '{"type":"module"}\n');
  await writeMetadata(join(control, 'control'), [
    `Package: ${packageName}`, `Version: ${version}`, 'Architecture: amd64',
    'Maintainer: Nexus Project <nexus-maintainers@example.invalid>',
    'Section: video', 'Priority: optional', `Depends: ${dependencies.join(', ')}`,
    'Description: Nexus local viewer runtime (appliance rehearsal)',
    ' No service or configuration is installed or activated by this package.', '',
  ].join('\n'));
  await normalizeDirectory(root, epoch);
  await chmod(join(payload, sandboxPath), 0o4755);
}

export async function packViewerDeb(options: { output: string; version: string; epoch: number }) {
  if (process.platform !== 'linux' || process.arch !== 'x64') throw new Error('Viewer packaging requires Linux amd64');
  const { version, epoch } = options;
  checkVersionAndEpoch(version, epoch);
  const repository = fileURLToPath(new URL('../../', import.meta.url));
  const nodeVersion = (await readFile(join(repository, '.nvmrc'), 'utf8')).trim();
  if (process.version !== `v${nodeVersion}`) throw new Error('Viewer packaging requires the pinned Node version');
  const destination = await realpath(options.output);
  const working = await mkdtemp(join(destination, '.viewer-deb-'));
  try {
    const root = join(working, 'root');
    const name = `${packageName}_${version}_amd64.deb`;
    const archive = join(working, name);
    const node = await realpath(process.execPath);
    await prepareViewerPackage({
      repository, node,
      nodeLicense: join(dirname(node), '../LICENSE'), root, version, epoch,
    });
    await exec('/usr/bin/dpkg-deb', [
      '--root-owner-group', '--threads-max=1', '-Zzstd', '-z6', '--build', root, archive,
    ], { env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', SOURCE_DATE_EPOCH: String(epoch), TMPDIR: working }, timeout: 120_000 });
    await link(archive, join(destination, name));
    return { package: packageName, version, architecture: 'amd64', archive: name, signed: false };
  } finally {
    await rm(working, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [output, version, sourceDate] = process.argv.slice(2);
  if (!output || !version || !sourceDate || !/^\d+$/.test(sourceDate) || process.argv.length !== 5) {
    console.error('Usage: npm run build:viewer-deb -- <existing output directory> <version> <source epoch>');
    process.exitCode = 1;
  } else {
    try {
      console.log(JSON.stringify(await packViewerDeb({ output, version, epoch: Number(sourceDate) })));
    } catch (error) {
      const reason = error instanceof Error && /^(?:Viewer packaging|Invalid package version|Expected a built|Expected executable|Viewer payload)/.test(error.message)
        ? error.message : 'Package build failed; check toolchain, required built artifacts, and destination.';
      console.error(reason);
      process.exitCode = 1;
    }
  }
}
