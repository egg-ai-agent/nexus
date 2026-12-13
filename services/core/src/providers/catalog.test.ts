import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOfflineContentCatalog } from './catalog.js';
import { inspectTorrent, normalizeMagnet } from './metadata.js';

type Value = string | number | Buffer | Value[] | { [key: string]: Value };

function encode(value: Value): Buffer {
  if (typeof value === 'number') return Buffer.from(`i${value}e`);
  if (typeof value === 'string' || Buffer.isBuffer(value)) {
    const bytes = Buffer.from(value);
    return Buffer.concat([Buffer.from(`${bytes.length}:`), bytes]);
  }
  if (Array.isArray(value)) return Buffer.concat([Buffer.from('l'), ...value.map(encode), Buffer.from('e')]);
  return Buffer.concat([
    Buffer.from('d'),
    ...Object.keys(value).sort().flatMap(key => [encode(key), encode(value[key]!)]),
    Buffer.from('e'),
  ]);
}

const fixtureHash = 'ab'.repeat(20);
const fixtureMagnet = `magnet:?xt=urn:btih:${fixtureHash}&tr=https%3A%2F%2Ffixture.invalid%2Fprivate&dn=ignore-me`;
const defaultTorrent = {
  length: 32768, name: 'original-clip.mp4', 'piece length': 32768, pieces: Buffer.alloc(20, 7),
};
const fixtureProviders = [{
  id: 'original-fixtures',
  entries: [{ title: 'Original Clip', magnet: fixtureMagnet }],
}];
const legalReview = {
  confirmed: true, basis: 'owner-created', reference: 'Synthetic fixtures created for Nexus',
  uploadAcknowledged: true,
};

function torrent(info: Value = defaultTorrent) {
  return encode({ announce: 'https://fixture.invalid/private', info });
}

function catalog(providers: unknown = []) {
  return createOfflineContentCatalog({
    resolveAdmin: (session: string) => session === 'owner' || session === 'another-admin' ? session : undefined,
    fixtureProviders: providers,
  });
}

afterEach(() => vi.useRealTimers());

describe('v1 magnet and torrent metadata boundaries', () => {
  it('normalizes hex, base32 and encoded BTIH without carrying transport hints', () => {
    expect(normalizeMagnet(fixtureMagnet.toUpperCase().replace('XT=', 'xt='))).toBe(fixtureHash);
    expect(normalizeMagnet(`magnet:?xt=urn%3Abtih%3A${'7'.repeat(32)}`)).toBe('ff'.repeat(20));
    expect(normalizeMagnet(`magnet:?xt=urn:btih:${'MZXW6YTB'.repeat(4)}`)).toBe(Buffer.from('fooba'.repeat(4)).toString('hex'));
  });

  it.each([
    `magnet:?xt=urn:btih:${fixtureHash}&xt=urn:btih:${fixtureHash}`,
    `magnet:?xt=urn:btih:${fixtureHash}#other`,
    `magnet:?xt=urn:btih:${fixtureHash}&tr=%`,
    `https://fixture.invalid?xt=urn:btih:${fixtureHash}`,
    'magnet:?xt=urn:btih:not-a-hash',
    `magnet:?xt=urn:btmh:${fixtureHash}`,
    `magnet:?xt=urn:btih:${fixtureHash}&dn=${'a'.repeat(8192)}`,
  ])('rejects malformed, ambiguous or unsupported magnet metadata %#', value => {
    expect(() => normalizeMagnet(value)).toThrow('invalid-metadata');
  });

  it('derives the hash from original info bytes and returns only file sizes and names', () => {
    const expected = createHash('sha1').update(encode(defaultTorrent)).digest('hex');
    expect(inspectTorrent(torrent())).toEqual({
      hash: expected, files: [{ name: 'original-clip.mp4', bytes: 32768, playable: true }],
    });
  });

  it.each([
    Buffer.from('d4:infod4:name3:foo4:name3:baree'),
    Buffer.from('d4:infod4:name3:foo6:lengthi5eee'),
    Buffer.from('d4:infod4:name03:fooee'),
    Buffer.from('d4:infod6:lengthi-0eee'),
    Buffer.from('d4:infodeeextra'),
    Buffer.from('l'.repeat(20) + 'e'.repeat(20)),
    Buffer.alloc(512 * 1024 + 1),
    torrent({ ...defaultTorrent, 'meta version': 2 }),
    torrent({ ...defaultTorrent, pieces: Buffer.alloc(21) }),
    torrent({ ...defaultTorrent, length: 129 * 1024 ** 3 }),
    torrent({ ...defaultTorrent, name: 'C:\\clip.mp4' }),
    torrent({ ...defaultTorrent, name: Buffer.from([0xff]) }),
    torrent({ ...defaultTorrent, name: '.hidden.mp4\u200b' }),
    torrent({ ...defaultTorrent, name: 'setup.sh' }),
  ])('rejects unsafe torrent byte or layout fixture %#', metainfo => {
    expect(() => inspectTorrent(metainfo)).toThrow('invalid-metadata');
  });

  it.each([
    [{ length: 32768, path: ['..', 'clip.mp4'] }],
    [{ length: 32768, path: ['/clip.mp4'] }],
    [{ length: 32768, path: ['folder\\clip.mp4'] }],
    [{ length: 32768, path: ['clip.mp4'], attr: 'l', 'symlink path': ['unsafe'] }],
    [{ length: 32768, path: ['clip.mp4'], 'path.utf-8': ['unsafe'] }],
    [{ length: 0, path: ['CLIP.MP4'] }, { length: 32768, path: ['clip.mp4'] }],
    [{ length: 0, path: ['folder'] }, { length: 32768, path: ['folder', 'clip.mp4'] }],
    [{ length: 32768, path: ['folder', 'clip.mp4'] }, { length: 0, path: ['folder'] }],
  ])('rejects torrent path spoofing, traversal or conflicts %#', (...args) => {
    // Vitest spreads each table row: all file records form one metainfo list.
    expect(() => inspectTorrent(torrent({
      name: 'original', 'piece length': 32768, pieces: Buffer.alloc(20), files: args as Value[],
    }))).toThrow('invalid-metadata');
  });
});

describe('offline content discovery and explicit import review', () => {
  it('has no providers by default and requires independently resolved admin identity', () => {
    const service = catalog();
    expect(() => service.search('owner', 'original-fixtures', 'clip')).toThrow('provider-unavailable');
    expect(() => service.search('viewer', 'original-fixtures', 'clip')).toThrow('admin-required');
    expect(() => service.submit('viewer', null)).toThrow('admin-required');
    expect(() => service.approve('viewer', null)).toThrow('admin-required');
    expect(() => service.review('viewer', null)).toThrow('admin-required');
    expect(() => catalog([{ ...fixtureProviders[0], url: 'https://fixture.invalid' }])).toThrow('invalid-input');
  });

  it('emits redacted summaries and scope-bound review IDs; discovery is not approval', () => {
    const service = catalog(fixtureProviders);
    expect(service.search('owner', 'original-fixtures', 'no-match')).toEqual([]);
    const [candidate] = service.search('owner', 'original-fixtures', 'cLiP');
    expect(candidate).toEqual({
      id: expect.any(String), title: 'Original Clip',
      provenance: { kind: 'fixture-provider', providerId: 'original-fixtures' }, sourceKind: 'magnet',
    });
    const id = candidate!.id;
    expect(() => service.review('another-admin', id)).toThrow('candidate-unavailable');
    expect(() => service.approve('another-admin', { candidateId: id, rights: legalReview })).toThrow('candidate-unavailable');
    expect(() => service.approve('owner', { candidateId: id })).toThrow('invalid-input');
    expect(() => service.approve('owner', {
      candidateId: id, rights: { ...legalReview, confirmed: false },
    })).toThrow('invalid-input');
    expect(() => service.approve('owner', {
      candidateId: id, rights: { ...legalReview, uploadAcknowledged: false },
    })).toThrow('invalid-input');
    expect(service.review('owner', id)).toEqual({ ...candidate, files: [] });
    const accepted = service.approve('owner', { candidateId: id, rights: legalReview });
    expect(accepted).toEqual({
      ...candidate, id: expect.not.stringMatching(id), status: 'approved-offline',
      rightsBasis: 'owner-created', confirmedAt: expect.any(Number), fileIndex: undefined,
    });
    expect(JSON.stringify(accepted)).not.toMatch(/fixture\.invalid|ignore-me|Synthetic fixtures|abababab/);
    expect(() => service.review('owner', id)).toThrow('candidate-unavailable');
  });

  it('requires a playable selection for multi-file requests and never exposes a path or byte payload', () => {
    const service = catalog();
    const candidate = service.submit('owner', {
      kind: 'torrent-file', title: 'Original collection', bytes: torrent({
        name: 'original', 'piece length': 32768, pieces: Buffer.alloc(20),
        files: [{ length: 100, path: ['script.sh'] }, { length: 100, path: ['subfolder', 'original.mkv'] }],
      }),
    });
    const input = { candidateId: candidate.id, rights: legalReview };
    expect(service.review('owner', candidate.id)).toEqual({
      ...candidate,
      files: [
        { index: 0, name: 'script.sh', bytes: 100, playable: false },
        { index: 1, name: 'original.mkv', bytes: 100, playable: true },
      ],
    });
    expect(() => service.approve('owner', input)).toThrow('file-selection-required');
    expect(() => service.approve('owner', { ...input, fileIndex: 0 })).toThrow('file-selection-required');
    expect(() => service.approve('owner', { ...input, fileIndex: 2 })).toThrow('file-selection-required');
    expect(service.approve('owner', { ...input, fileIndex: 1 })).toMatchObject({ fileIndex: 1, status: 'approved-offline' });
  });

  it('deduplicates the same hash between uploaded metainfo and a manual magnet', () => {
    const service = catalog();
    const first = service.submit('owner', { kind: 'torrent-file', title: 'Original', bytes: torrent() });
    const second = service.submit('owner', {
      kind: 'magnet', title: 'Original alternate',
      magnet: `magnet:?xt=urn:btih:${inspectTorrent(torrent()).hash.toUpperCase()}`,
    });
    expect(service.approve('owner', { candidateId: first.id, rights: legalReview })).toMatchObject({ fileIndex: 0 });
    expect(() => service.approve('owner', { candidateId: second.id, rights: legalReview })).toThrow('source-already-approved');
  });

  it('bounds pending discovery, releases expired reviews, and refuses their replay', () => {
    vi.useFakeTimers({ now: new Date('2026-12-13T00:00:00Z') });
    const service = catalog([{
      id: 'lots-of-fixtures',
      entries: Array.from({ length: 21 }, (_, index) => ({
        title: `Original fixture ${index}`, magnet: fixtureMagnet,
      })),
    }]);
    const search = () => service.search('owner', 'lots-of-fixtures', 'original');
    const pending = search();
    expect(pending).toHaveLength(20);
    for (let count = 0; count < 5; count++) search();
    expect(search).toThrow('capacity-exceeded');
    vi.advanceTimersByTime(15 * 60 * 1000);
    expect(() => service.review('owner', pending[0]!.id)).toThrow('candidate-unavailable');
    expect(search()).toHaveLength(20);
  });
});
