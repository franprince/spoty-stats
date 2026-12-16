import { isIP } from 'node:net';
import type { Options } from './types';

interface CidrRule {
  version: 4 | 6;
  network: bigint;
  mask: bigint;
}

export function normalizeIp(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value) return null;
  if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1);
  const zone = value.indexOf('%');
  if (zone !== -1) value = value.slice(0, zone);
  value = value.toLowerCase();
  if (value.startsWith('::ffff:') && isIP(value.slice(7)) === 4) {
    value = value.slice(7);
  }
  return isIP(value) ? value : null;
}

function parseIpv4(ip: string): bigint | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let result = 0n;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    result = (result << 8n) | BigInt(n);
  }
  return result;
}

function parseIpv6(ip: string): bigint | null {
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const expandSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(':');
    const groups: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.includes('.')) {
        if (i !== tokens.length - 1) return null;
        const v4 = parseIpv4(token);
        if (v4 === null) return null;
        groups.push(Number((v4 >> 16n) & 0xffffn), Number(v4 & 0xffffn));
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        groups.push(parseInt(token, 16));
      }
    }
    return groups;
  };
  const left = expandSide(halves[0]);
  const right = halves.length === 2 ? expandSide(halves[1]) : [];
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [
    ...left,
    ...Array.from({ length: missing }, () => 0),
    ...right,
  ];
  let result = 0n;
  for (const group of groups) result = (result << 16n) | BigInt(group);
  return result;
}

function parseIpAddress(ip: string): { version: 4 | 6; value: bigint } | null {
  const version = isIP(ip);
  if (version === 4) {
    const value = parseIpv4(ip);
    return value === null ? null : { version: 4, value };
  }
  if (version === 6) {
    const value = parseIpv6(ip);
    return value === null ? null : { version: 6, value };
  }
  return null;
}

function compileRule(entry: string): CidrRule {
  const slash = entry.indexOf('/');
  const rawIp = slash === -1 ? entry : entry.slice(0, slash);
  const ip = normalizeIp(rawIp);
  if (!ip) throw new Error(`Invalid trusted proxy entry: ${entry}`);
  const parsed = parseIpAddress(ip);
  if (!parsed) throw new Error(`Invalid trusted proxy entry: ${entry}`);
  const bits = parsed.version === 4 ? 32 : 128;
  const prefix = slash === -1 ? bits : Number(entry.slice(slash + 1));
  if (
    slash !== -1 &&
    (!/^\d+$/.test(entry.slice(slash + 1)) || prefix < 0 || prefix > bits)
  ) {
    throw new Error(`Invalid trusted proxy prefix: ${entry}`);
  }
  const mask =
    prefix === 0
      ? 0n
      : ((1n << BigInt(bits)) - 1n) ^ ((1n << BigInt(bits - prefix)) - 1n);
  return {
    version: parsed.version,
    network: parsed.value & mask,
    mask,
  };
}

export function parseTrustedProxies(
  value: string | string[] | undefined,
): string[] {
  if (!value) return [];
  const rawList = Array.isArray(value) ? value : value.split(',');
  const entries: string[] = [];
  for (const item of rawList) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (trimmed.toLowerCase() === 'loopback') {
      entries.push('127.0.0.1/8', '::1/128');
    } else {
      entries.push(trimmed);
    }
  }
  return entries;
}

export function canonicalClientKey(ip: string): string {
  const parsed = parseIpAddress(ip);
  if (!parsed || parsed.version === 4) return ip;
  if (parsed.value === 1n) return '::1';
  const prefix = parsed.value >> 64n;
  const groups = [
    Number((prefix >> 48n) & 0xffffn).toString(16),
    Number((prefix >> 32n) & 0xffffn).toString(16),
    Number((prefix >> 16n) & 0xffffn).toString(16),
    Number(prefix & 0xffffn).toString(16),
  ];
  return `${groups.join(':')}::/64`;
}

export function createClientKeyResolver(
  options: Pick<Options, 'clientKey' | 'trustedProxies'>,
) {
  const rules = parseTrustedProxies(options.trustedProxies).map(compileRule);
  function isTrusted(ip: string): boolean {
    if (rules.length === 0) return false;
    const parsed = parseIpAddress(ip);
    if (!parsed) return false;
    return rules.some(
      (rule) =>
        rule.version === parsed.version &&
        (parsed.value & rule.mask) === rule.network,
    );
  }
  return function resolveClientKey(req: Request, directIp?: string): string {
    const raw = (directIp ?? options.clientKey?.(req))?.trim();
    if (!raw) return 'default';
    const peer = normalizeIp(raw);
    if (!peer) return raw;
    if (rules.length === 0 || !isTrusted(peer)) return canonicalClientKey(peer);
    const forwarded = req.headers.get('X-Forwarded-For');
    if (!forwarded) return canonicalClientKey(peer);
    const hops = forwarded.split(',');
    let lastTrusted: string | null = null;
    for (let i = hops.length - 1; i >= 0; i--) {
      const hop = normalizeIp(hops[i]);
      if (!hop) break;
      if (!isTrusted(hop)) return canonicalClientKey(hop);
      lastTrusted = hop;
    }
    return canonicalClientKey(lastTrusted ?? peer);
  };
}
