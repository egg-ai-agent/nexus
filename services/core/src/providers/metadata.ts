import { createHash } from 'node:crypto';
import { ContentProviderError } from './errors.js';

const base32 = 'abcdefghijklmnopqrstuvwxyz234567';
const maxMetainfoBytes = 512 * 1024;
const maxPayloadBytes = 128 * 1024 ** 3;
const maxPieceBytes = 16 * 1024 ** 2;
const maxFiles = 128;
const maxPathComponents = 12;
const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function invalid(): never {
  throw new ContentProviderError('invalid-metadata');
}

export function normalizeMagnet(magnet: string) {
  if (magnet.length > 8_192 || !/^magnet:\?/i.test(magnet)
    || /[\p{Cc}\s#]|%(?![a-f0-9]{2})/iu.test(magnet)) invalid();

  const topics = new URLSearchParams(magnet.slice(8)).getAll('xt');
  const topic = topics[0]?.toLowerCase();
  if (topics.length !== 1 || !topic?.startsWith('urn:btih:')) invalid();
  const hash = topic.slice(9);
  if (/^[a-f0-9]{40}$/.test(hash)) return hash;
  if (!/^[a-z2-7]{32}$/.test(hash)) invalid();

  const bytes = Buffer.alloc(20);
  let remainder = 0;
  let bits = 0;
  let offset = 0;
  for (const digit of hash) {
    remainder = (remainder << 5) | base32.indexOf(digit);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes[offset++] = remainder >> bits;
      remainder &= (1 << bits) - 1;
    }
  }
  return bytes.toString('hex');
}

type Dictionary = Map<string, Bencoded>;
type Bencoded = {
  value: Buffer | number | Bencoded[] | Dictionary;
  start: number;
  end: number;
};

function parseBencode(bytes: Buffer): Bencoded {
  let position = 0;
  let nodes = 0;
  const peek = () => bytes[position];
  const isDigit = (byte: number | undefined) => byte !== undefined && byte >= 0x30 && byte <= 0x39;

  function numeric(delimiter: number) {
    const end = bytes.indexOf(delimiter, position);
    if (end < 0 || end - position > 17) invalid();
    const raw = bytes.toString('latin1', position, end);
    if (!/^(?:0|-?[1-9][0-9]*)$/.test(raw)) invalid();
    position = end + 1;
    const value = Number(raw);
    if (!Number.isSafeInteger(value)) invalid();
    return value;
  }

  function readBytes() {
    if (!isDigit(peek())) invalid();
    const length = numeric(0x3a); // :
    const end = position + length;
    if (end > bytes.length) invalid();
    const value = bytes.subarray(position, end);
    position = end;
    return value;
  }

  function read(depth: number): Bencoded {
    if (depth > 16 || ++nodes > 8_192) invalid();
    const start = position;
    const token = peek();
    let value: Bencoded['value'];
    if (token === 0x69) { // i
      position++;
      value = numeric(0x65); // e
    } else if (token === 0x6c) { // l
      position++;
      const entries: Bencoded[] = [];
      while (peek() !== 0x65) entries.push(read(depth + 1));
      position++;
      value = entries;
    } else if (token === 0x64) { // d
      position++;
      const entries: Dictionary = new Map();
      let previous: Buffer | undefined;
      while (peek() !== 0x65) {
        const key = readBytes();
        if (previous && Buffer.compare(key, previous) <= 0) invalid();
        previous = key;
        // Latin-1 is lossless for dictionary keys, unlike decoding them as text.
        entries.set(key.toString('latin1'), read(depth + 1));
      }
      position++;
      value = entries;
    } else {
      value = readBytes();
    }
    return { value, start, end: position };
  }

  const value = read(0);
  if (position !== bytes.length) invalid();
  return value;
}

function dictionary(entry?: Bencoded) {
  if (!(entry?.value instanceof Map)) invalid();
  return entry.value;
}

function size(entry?: Bencoded) {
  if (typeof entry?.value !== 'number' || entry.value < 0) invalid();
  return entry.value;
}

function hasUnsupportedPaths(value: Dictionary) {
  return ['attr', 'symlink path', 'name.utf-8', 'path.utf-8'].some(key => value.has(key));
}

function pathComponent(entry?: Bencoded) {
  if (!Buffer.isBuffer(entry?.value) || entry.value.length < 1 || entry.value.length > 120) invalid();
  let value: string;
  try {
    value = text.decode(entry.value);
  } catch {
    invalid();
  }
  // Do not canonicalize an unsafe filename into a valid but different path.
  if (value !== value.normalize('NFC') || /[\p{Cc}\p{Cf}<>:"/\\|?*]/u.test(value)
    || value.trim() !== value || value.endsWith('.')
    || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)) invalid();
  return value;
}

type MetainfoFile = { name: string; bytes: number; playable: boolean };

export function inspectTorrent(input: Uint8Array): { hash: string; files: MetainfoFile[] } {
  if (input.byteLength > maxMetainfoBytes || input.byteLength === 0) invalid();
  const bytes = Buffer.from(input);
  const infoEntry = dictionary(parseBencode(bytes)).get('info');
  const info = dictionary(infoEntry);
  if (!infoEntry || info.has('meta version') || info.has('file tree') || hasUnsupportedPaths(info)) invalid();
  const name = pathComponent(info.get('name'));
  const pieceLength = size(info.get('piece length'));
  if (pieceLength === 0 || pieceLength > maxPieceBytes) invalid();
  const pieces = info.get('pieces')?.value;
  if (!Buffer.isBuffer(pieces)) invalid();

  const fileList = info.get('files')?.value;
  if (fileList !== undefined && (info.has('length') || !Array.isArray(fileList)
    || fileList.length < 1 || fileList.length > maxFiles)) invalid();

  const paths = new Set<string>();
  const directories = new Set<string>();
  const files: MetainfoFile[] = [];
  let total = 0;
  function addFile(path: string[], length: number) {
    total += length;
    if (!Number.isSafeInteger(total) || total > maxPayloadBytes) invalid();

    const key = path.join('/').toLowerCase().normalize('NFC');
    if (paths.has(key) || directories.has(key)) invalid();
    for (let count = 1; count < path.length; count++) {
      const prefix = path.slice(0, count).join('/').toLowerCase().normalize('NFC');
      if (paths.has(prefix)) invalid();
      directories.add(prefix);
    }
    paths.add(key);
    const basename = path.at(-1)!;
    files.push({ name: basename, bytes: length, playable: length > 0 && /\.(?:mp4|mkv)$/i.test(basename) });
  }

  if (Array.isArray(fileList)) {
    for (const entry of fileList) {
      const file = dictionary(entry);
      const path = file.get('path')?.value;
      if (hasUnsupportedPaths(file) || !Array.isArray(path) || path.length < 1 || path.length > maxPathComponents) invalid();
      addFile(path.map(pathComponent), size(file.get('length')));
    }
  } else {
    addFile([name], size(info.get('length')));
  }

  if (!files.some(file => file.playable) || pieces.length !== Math.ceil(total / pieceLength) * 20) invalid();
  return {
    hash: createHash('sha1').update(bytes.subarray(infoEntry.start, infoEntry.end)).digest('hex'),
    files,
  };
}
