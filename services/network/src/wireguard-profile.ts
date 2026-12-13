import { isIP } from 'node:net';
import { z } from 'zod';

const maxProfileBytes = 16 * 1024;
const maxLineLength = 512;

type IpAddress = Readonly<{ address: string; family: 4 | 6 }>;
type TunnelAddress = IpAddress & Readonly<{ prefixLength: number }>;
type Endpoint = Readonly<{ host: string; kind: 'ipv4' | 'ipv6' | 'hostname'; port: number }>;

// Validation describes a provider's offer, not active network state or route policy.
type ProfileSummary = Readonly<{
  endpointKind: Endpoint['kind'];
  hasIpv6Address: boolean;
  advertisesIpv6Default: boolean;
  resolverCount: number;
}>;

type PrivateProfile = Readonly<{
  privateKey: string;
  peerPublicKey: string;
  presharedKey?: string;
  addresses: readonly TunnelAddress[];
  resolverCandidates: readonly IpAddress[];
  endpoint: Endpoint;
  advertisesIpv6Default: boolean;
  keepaliveSeconds: number;
}>;

export interface ImportedWireGuardProfile {
  describe(): ProfileSummary;
  /** Sensitive. Only a trusted service may read this; do not serialize it to clients or logs. */
  forPrivilegedSetup(): PrivateProfile;
}

export class WireGuardProfileError extends Error {
  constructor() {
    super('Unsupported or invalid WireGuard profile.');
    this.name = 'WireGuardProfileError';
  }
}

const wireGuardKey = z.string().regex(/^[A-Za-z0-9+/]{43}=$/).refine(value => {
  const bytes = Buffer.from(value, 'base64');
  return bytes.length === 32 && bytes.toString('base64') === value && bytes.some(byte => byte !== 0);
});

const interfaceFields = z.strictObject({
  privatekey: wireGuardKey,
  address: z.string(),
  dns: z.string().optional(),
});

const peerFields = z.strictObject({
  publickey: wireGuardKey,
  presharedkey: wireGuardKey.optional(),
  endpoint: z.string(),
  allowedips: z.string(),
  persistentkeepalive: z.string().optional(),
});

function readFields(source: Uint8Array) {
  if (!(source instanceof Uint8Array) || source.byteLength === 0 || source.byteLength > maxProfileBytes) {
    throw new WireGuardProfileError();
  }

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(source).replaceAll('\r\n', '\n');
  } catch {
    throw new WireGuardProfileError();
  }
  for (const character of text) {
    const code = character.charCodeAt(0);
    if ((code < 32 && character !== '\t' && character !== '\n') || code === 127) throw new WireGuardProfileError();
  }

  const sections = [new Map<string, string>(), new Map<string, string>()] as const;
  let nextSection = 0;
  let fields: Map<string, string> | undefined;
  for (const rawLine of text.split('\n')) {
    if (rawLine.length > maxLineLength) throw new WireGuardProfileError();
    const line = rawLine.split('#', 1)[0]!.trim();
    if (!line) continue;
    if (line.toLowerCase() === ['[interface]', '[peer]'][nextSection]) {
      fields = sections[nextSection++];
      continue;
    }
    const match = /^([A-Za-z]+)\s*=\s*(.+)$/.exec(line);
    const key = match?.[1]?.toLowerCase();
    const value = match?.[2]?.trim();
    if (!fields || !key || !value || fields.has(key)) throw new WireGuardProfileError();
    fields.set(key, value);
  }
  if (nextSection !== sections.length) throw new WireGuardProfileError();
  return sections.map(section => Object.fromEntries(section));
}

function parseIp(value: string): IpAddress | undefined {
  if (value.includes('%')) return undefined; // No host interface zone identifiers.
  const family = isIP(value);
  if (family !== 4 && family !== 6) return undefined;
  const address = family === 4 ? value : new URL(`http://[${value}]/`).hostname.slice(1, -1);
  if (address.startsWith('::ffff:')) return undefined; // Avoid ambiguous address families.
  return Object.freeze({ address, family });
}

function boundedInteger(value: string, min: number, max: number) {
  const number = Number(value);
  if (!/^[0-9]+$/.test(value) || !Number.isSafeInteger(number) || number < min || number > max) {
    throw new WireGuardProfileError();
  }
  return number;
}

function parseAddresses(value: string): readonly TunnelAddress[] {
  const families = new Set<IpAddress['family']>();
  const addresses = value.split(',').map(candidate => {
    const [host, prefix, extra] = candidate.trim().split('/');
    const ip = parseIp(host ?? '');
    if (!ip || families.has(ip.family) || extra !== undefined || ip.address === '0.0.0.0' || ip.address === '::') {
      throw new WireGuardProfileError();
    }
    families.add(ip.family);
    const maxPrefix = ip.family === 4 ? 32 : 128;
    return Object.freeze({ ...ip, prefixLength: prefix === undefined ? maxPrefix : boundedInteger(prefix, 1, maxPrefix) });
  });
  if (!families.has(4)) throw new WireGuardProfileError();
  return Object.freeze(addresses);
}

function parseResolvers(value?: string): readonly IpAddress[] {
  const values = value === undefined ? [] : value.split(',');
  if (values.length > 4) throw new WireGuardProfileError();
  const addresses = new Set<string>();
  return Object.freeze(values.map(candidate => {
    const ip = parseIp(candidate.trim());
    if (!ip || addresses.has(ip.address) || /^(?:0\.0\.0\.0|127\..*|::|::1)$/.test(ip.address)) {
      throw new WireGuardProfileError();
    }
    addresses.add(ip.address);
    return ip;
  }));
}

function parseEndpoint(value: string): Endpoint {
  const match = /^(?:\[([^\]]+)\]|([^:]+)):([0-9]+)$/.exec(value);
  const host = match?.[1] ?? match?.[2];
  const rawPort = match?.[3];
  if (!host || !rawPort) throw new WireGuardProfileError();

  const port = boundedInteger(rawPort, 1, 65535);
  const ip = parseIp(host);
  if (match[1] && ip?.family === 6) return Object.freeze({ host: ip.address, kind: 'ipv6', port });
  if (match[1]) throw new WireGuardProfileError();
  if (ip?.family === 4) return Object.freeze({ host: ip.address, kind: 'ipv4', port });

  const domain = host.toLowerCase().replace(/\.$/, '');
  const labels = domain.split('.');
  if (domain.length > 253 || labels.length < 2 || !/[a-z]/.test(labels.at(-1) ?? '') || labels.some(label =>
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)
  )) throw new WireGuardProfileError();
  return Object.freeze({ host: domain, kind: 'hostname', port });
}

function parseDefaultRoutes(value: string) {
  const routes = value.split(',').map(candidate => {
    const [host, prefix, extra] = candidate.trim().split('/');
    const ip = parseIp(host ?? '');
    if (!ip || prefix !== '0' || extra !== undefined || !['0.0.0.0', '::'].includes(ip.address)) {
      throw new WireGuardProfileError();
    }
    return ip.family;
  });
  if (!routes.includes(4) || routes.length !== new Set(routes).size) throw new WireGuardProfileError();
  return routes.includes(6);
}

/** Parse downloaded WireGuard text offline. No network, command execution, or persistence. */
export function importWireGuardProfile(source: Uint8Array): ImportedWireGuardProfile {
  const [rawInterface, rawPeer] = readFields(source);
  const iface = interfaceFields.safeParse(rawInterface);
  const peer = peerFields.safeParse(rawPeer);
  if (!iface.success || !peer.success) throw new WireGuardProfileError();

  const keepalive = peer.data.persistentkeepalive ?? 'off';
  const profile: PrivateProfile = Object.freeze({
    privateKey: iface.data.privatekey,
    peerPublicKey: peer.data.publickey,
    ...(peer.data.presharedkey ? { presharedKey: peer.data.presharedkey } : {}),
    addresses: parseAddresses(iface.data.address),
    resolverCandidates: parseResolvers(iface.data.dns),
    endpoint: parseEndpoint(peer.data.endpoint),
    advertisesIpv6Default: parseDefaultRoutes(peer.data.allowedips),
    keepaliveSeconds: keepalive.toLowerCase() === 'off' ? 0 : boundedInteger(keepalive, 0, 65535),
  });

  return Object.freeze({
    describe: () => Object.freeze({
      endpointKind: profile.endpoint.kind,
      hasIpv6Address: profile.addresses.some(address => address.family === 6),
      advertisesIpv6Default: profile.advertisesIpv6Default,
      resolverCount: profile.resolverCandidates.length,
    }),
    forPrivilegedSetup: () => profile,
  });
}
