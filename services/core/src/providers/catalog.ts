import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ContentProviderError } from './errors.js';
import { inspectTorrent, normalizeMagnet } from './metadata.js';

const adminId = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const providerId = z.string().regex(/^[a-z0-9-]{1,48}$/);
const candidateId = z.uuid();
const plainText = (max: number) =>
  z.string().trim().min(1).max(max).refine(value => !/[\p{Cc}\p{Cf}]/u.test(value));
const displayTitle = plainText(120).refine(value => !/magnet:|[a-z][a-z0-9+.-]*:\/\//i.test(value));
const magnet = z.string().max(8_192);
const fixtureConfig = z.array(z.object({
  id: providerId,
  entries: z.array(z.object({ title: displayTitle, magnet }).strict()).max(64),
}).strict()).max(8);
const upload = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('magnet'), title: displayTitle, magnet }).strict(),
  z.object({ kind: z.literal('torrent-file'), title: displayTitle, bytes: z.instanceof(Uint8Array) }).strict(),
]);
const approval = z.object({
  candidateId,
  rights: z.object({
    confirmed: z.literal(true),
    basis: z.enum(['owner-created', 'open-license', 'explicit-permission']),
    reference: plainText(256),
    uploadAcknowledged: z.literal(true),
  }).strict(),
  fileIndex: z.number().int().nonnegative().optional(),
}).strict();

const maxSearchResults = 20;
const maxPending = 128;
const maxApproved = 256;
const reviewMs = 15 * 60 * 1000;

type Provenance = { kind: 'manual' } | { kind: 'fixture-provider'; providerId: string };
type Candidate = {
  id: string;
  title: string;
  provenance: Provenance;
  sourceKind: 'magnet' | 'torrent-file';
};
type Pending = {
  candidate: Candidate;
  owner: string;
  hash: string;
  files?: ReturnType<typeof inspectTorrent>['files'];
  expiresAt: number;
};
type Draft = Pick<Pending, 'hash' | 'files'> & Omit<Candidate, 'id'>;
type RecordedImport = {
  source: Candidate;
  reviewedBy: string;
  rights: z.output<typeof approval>['rights'];
  confirmedAt: number;
  fileIndex?: number;
};
type FixtureEntry = { title: string; hash: string };
type DiscoveryProvider = { search(query: string): FixtureEntry[] };

function checked<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw new ContentProviderError('invalid-input');
  return result.data;
}

function summary(candidate: Candidate): Candidate {
  return { ...candidate, provenance: { ...candidate.provenance } };
}

/**
 * Server-only, in-memory boundary. resolveAdmin must use trusted session
 * state, never a caller-supplied role field. No code here opens files or
 * issues network requests.
 */
export function createOfflineContentCatalog<Session>(options: {
  resolveAdmin(session: Session): string | undefined;
  fixtureProviders?: unknown;
}) {
  const providers = new Map<string, DiscoveryProvider>();
  for (const { id, entries } of checked(fixtureConfig, options.fixtureProviders === undefined ? [] : options.fixtureProviders)) {
    if (providers.has(id)) throw new ContentProviderError('invalid-input');
    const fixtures = entries.map(entry => ({ title: entry.title, hash: normalizeMagnet(entry.magnet) }));
    providers.set(id, {
      search: query => fixtures.filter(entry => entry.title.toLowerCase().includes(query)).slice(0, maxSearchResults),
    });
  }

  const pending = new Map<string, Pending>();
  const approved = new Map<string, RecordedImport>();

  function requireAdmin(session: Session) {
    const result = adminId.safeParse(options.resolveAdmin(session));
    if (!result.success) throw new ContentProviderError('admin-required');
    return result.data;
  }

  function removeExpired(now: number) {
    for (const [id, request] of pending) {
      if (request.expiresAt <= now) pending.delete(id);
    }
  }

  function addCandidates(owner: string, entries: Draft[]) {
    const now = Date.now();
    removeExpired(now);
    if (pending.size + entries.length > maxPending) throw new ContentProviderError('capacity-exceeded');
    return entries.map(({ hash, files, ...display }) => {
      const candidate = { ...display, id: randomUUID() };
      pending.set(candidate.id, { hash, ...(files === undefined ? {} : { files }), candidate, owner, expiresAt: now + reviewMs });
      return summary(candidate);
    });
  }

  function reviewedCandidate(owner: string, id: string) {
    removeExpired(Date.now());
    const request = pending.get(id);
    if (!request || request.owner !== owner) throw new ContentProviderError('candidate-unavailable');
    return request;
  }

  return {
    submit(session: Session, input: unknown) {
      const owner = requireAdmin(session);
      const submission = checked(upload, input);
      const source = submission.kind === 'magnet'
        ? { hash: normalizeMagnet(submission.magnet) }
        : inspectTorrent(submission.bytes);
      return addCandidates(owner, [{
        ...source, title: submission.title, provenance: { kind: 'manual' }, sourceKind: submission.kind,
      }])[0]!;
    },

    search(session: Session, id: unknown, query: unknown) {
      const owner = requireAdmin(session);
      const configuredId = checked(providerId, id);
      const provider = providers.get(configuredId);
      if (!provider) throw new ContentProviderError('provider-unavailable');
      const fixtures = provider.search(checked(plainText(80), query).toLowerCase());
      return addCandidates(owner, fixtures.map(result => ({
        ...result, provenance: { kind: 'fixture-provider', providerId: configuredId }, sourceKind: 'magnet',
      })));
    },

    review(session: Session, id: unknown) {
      const request = reviewedCandidate(requireAdmin(session), checked(candidateId, id));
      return {
        ...summary(request.candidate),
        files: request.files?.map((file, index) => ({ index, ...file })) ?? [],
      };
    },

    approve(session: Session, input: unknown) {
      const owner = requireAdmin(session);
      const decision = checked(approval, input);
      const request = reviewedCandidate(owner, decision.candidateId);
      if (approved.has(request.hash)) throw new ContentProviderError('source-already-approved');
      const fileIndex = decision.fileIndex ?? (request.files?.length === 1 ? 0 : undefined);
      if (request.files ? fileIndex === undefined || !request.files[fileIndex]?.playable : fileIndex !== undefined) {
        throw new ContentProviderError('file-selection-required');
      }
      if (approved.size >= maxApproved) throw new ContentProviderError('capacity-exceeded');

      const record: RecordedImport = {
        source: { ...request.candidate, id: randomUUID() },
        reviewedBy: owner,
        rights: decision.rights,
        confirmedAt: Date.now(),
        ...(fileIndex === undefined ? {} : { fileIndex }),
      };
      approved.set(request.hash, record);
      pending.delete(request.candidate.id);
      return {
        ...summary(record.source),
        status: 'approved-offline' as const,
        rightsBasis: record.rights.basis,
        confirmedAt: record.confirmedAt,
        fileIndex,
      };
    },
  };
}
