import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { importWireGuardProfile, WireGuardProfileError } from './wireguard-profile.js';

function fixture({
  address = '10.5.0.2/32',
  dns = 'DNS = 192.0.2.53, 192.0.2.54\n',
  endpoint = 'vpn.example.test:51820',
  routes = '0.0.0.0/0, ::/0',
  extraInterface = '',
  extraPeer = 'PersistentKeepalive = 25\n',
} = {}) {
  const privateKey = randomBytes(32).toString('base64');
  const peerPublicKey = randomBytes(32).toString('base64');
  const profile = `# Synthetic provider fixture
[Interface]
PrivateKey = ${privateKey}
Address = ${address}
${dns}${extraInterface}
[Peer]
PublicKey = ${peerPublicKey}
Endpoint = ${endpoint}
AllowedIPs = ${routes}
${extraPeer}`;
  return { privateKey, peerPublicKey, profile };
}

const parse = (profile: string) => importWireGuardProfile(Buffer.from(profile));

describe('VPN-01 offline WireGuard profile import', () => {
  it('reads a synthetic downloaded-provider profile without marking it active', () => {
    const { privateKey, peerPublicKey, profile } = fixture();
    const imported = parse(profile.replaceAll('\n', '\r\n'));
    expect(imported.describe()).toEqual({
      endpointKind: 'hostname', hasIpv6Address: false, advertisesIpv6Default: true, resolverCount: 2,
    });
    expect(imported.forPrivilegedSetup()).toEqual({
      privateKey, peerPublicKey,
      addresses: [{ address: '10.5.0.2', family: 4, prefixLength: 32 }],
      resolverCandidates: [{ address: '192.0.2.53', family: 4 }, { address: '192.0.2.54', family: 4 }],
      endpoint: { host: 'vpn.example.test', kind: 'hostname', port: 51820 },
      advertisesIpv6Default: true, keepaliveSeconds: 25,
    });
    expect(Object.isFrozen(imported.forPrivilegedSetup().addresses[0])).toBe(true);
  });

  it('normalizes IPv6 literals and preserves optional credentials for privileged setup only', () => {
    const presharedKey = randomBytes(32).toString('base64');
    const { privateKey, peerPublicKey, profile } = fixture({
      address: '10.5.0.2, 2001:DB8:0::2/64',
      dns: 'DNS = 2001:DB8:0::53\n',
      endpoint: '[2001:0DB8::1]:12345',
      extraPeer: `PresharedKey = ${presharedKey} # sample comment\nPersistentKeepalive=off`,
    });
    const imported = parse(profile);
    expect(imported.forPrivilegedSetup()).toMatchObject({
      addresses: [{ address: '10.5.0.2', prefixLength: 32 }, { address: '2001:db8::2', prefixLength: 64 }],
      endpoint: { host: '2001:db8::1', kind: 'ipv6' },
      resolverCandidates: [{ address: '2001:db8::53', family: 6 }],
      presharedKey, keepaliveSeconds: 0,
    });
    const output = [inspect(imported), JSON.stringify(imported), JSON.stringify(imported.describe())].join('\n');
    for (const sensitive of [privateKey, peerPublicKey, presharedKey, '2001:db8::1']) {
      expect(output).not.toContain(sensitive);
    }
  });

  it('accepts an IPv4-only profile with DNS omitted for future tunnel resolver configuration', () => {
    const { profile } = fixture({ dns: '', endpoint: '198.51.100.12:1', routes: '0.0.0.0/0', extraPeer: '' });
    expect(parse(profile).forPrivilegedSetup()).toMatchObject({
      resolverCandidates: [],
      endpoint: { kind: 'ipv4', port: 1 },
      keepaliveSeconds: 0,
      advertisesIpv6Default: false,
    });
  });

  it.each(['PreUp', 'PostDown', 'Table', 'SaveConfig', 'FwMark', 'MTU', 'ListenPort'])('rejects %s instead of applying host policy', key => {
    const { privateKey, profile } = fixture({ extraInterface: `${key} = ${randomBytes(24).toString('hex')}\n` });
    try {
      parse(profile);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(WireGuardProfileError);
      expect(inspect(error)).not.toContain(privateKey);
      expect(inspect(error)).not.toContain(`${key} =`);
    }
  });

  it.each([
    { address: '10.0.0.2/0' },
    { address: '10.0.0.2/33' },
    { address: '2001:db8::1/128' },
    { address: '10.0.0.2/32, 10.0.0.3/32' },
    { dns: 'DNS = localhost\n' },
    { dns: 'DNS = 127.0.0.53\n' },
    { dns: 'DNS = ::ffff:127.0.0.53\n' },
    { dns: 'DNS = ::1\n' },
    { dns: 'DNS = 192.0.2.53,\n' },
    { endpoint: 'https://vpn.example.test:51820' },
    { endpoint: 'vpn.example.test:65536' },
    { endpoint: 'vpn.example.test:0' },
    { endpoint: '2001:db8::1:51820' },
    { endpoint: '[fe80::1%eth0]:51820' },
    { endpoint: '999.0.0.1:51820' },
    { endpoint: 'vpn.example.test:51820;script' },
    { routes: '10.0.0.0/8' },
    { routes: '::/0' },
    { routes: '0.0.0.0/0, 0.0.0.0/0' },
    { routes: '0.0.0.0/0, 2001:db8::/32' },
    { extraPeer: 'PersistentKeepalive = 65536\n' },
    { extraPeer: 'PersistentKeepalive = 1e2\n' },
  ])('rejects unsupported or malformed network fields %#', options => {
    expect(() => parse(fixture(options).profile)).toThrow(WireGuardProfileError);
  });

  it('rejects repeated sections, duplicate fields, and missing required sections', () => {
    const { privateKey, profile } = fixture();
    for (const altered of [
      profile + '\n[Peer]\n',
      `[Interface]\n${profile}`,
      profile.replace('[Peer]', `privatekey = ${privateKey}\n[Peer]`),
      profile.replace(/\[Peer\][\s\S]*$/, ''),
      profile.replace('[Peer]', '[Unknown]'),
    ]) expect(() => parse(altered)).toThrow(WireGuardProfileError);
  });

  it('rejects invalid encoding, excessive input, oversized lines, and invalid keys without echoing them', () => {
    const { privateKey, profile } = fixture();
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const nonCanonical = `${privateKey.slice(0, 42)}${alphabet[alphabet.indexOf(privateKey[42]!) + 1]}=`;
    expect(Buffer.from(nonCanonical, 'base64')).toEqual(Buffer.from(privateKey, 'base64'));
    for (const input of [
      Buffer.from([0xc0, 0xaf]),
      Buffer.alloc(16 * 1024 + 1),
      Buffer.from(`#${'a'.repeat(512)}\n${profile}`),
      Buffer.from(profile + '\0'),
      Buffer.from(profile.replace(privateKey, privateKey.slice(1))),
      Buffer.from(profile.replace(privateKey, Buffer.alloc(32).toString('base64'))),
      Buffer.from(profile.replace(privateKey, nonCanonical)),
    ]) expect(() => importWireGuardProfile(input)).toThrow('Unsupported or invalid WireGuard profile.');
  });
});
