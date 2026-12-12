import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';

/*
 * Fetches a learner-supplied URL without letting it reach our own network (SSRF):
 *  - http/https only, on an allow-listed port;
 *  - every address the hostname resolves to must be public, and the connection is pinned
 *    to the address we checked (no DNS rebinding between check and connect);
 *  - each redirect is re-validated; small timeout and body cap; no cookies or credentials.
 */

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local, incl. cloud metadata 169.254.169.254
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved + broadcast
] as const) {
  blocked.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96], // NAT64 can map to private IPv4
  ['100::', 64],
  ['2001:db8::', 32],
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['ff00::', 8], // multicast
] as const) {
  blocked.addSubnet(net, prefix, 'ipv6');
}

/** True if a URL check must not connect to this address. Unparseable input counts as blocked. */
export function isBlockedAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return blocked.check(ip, 'ipv4');
  if (family !== 6) return true;
  const lower = ip.toLowerCase();
  // IPv4-mapped/compatible IPv6 (::ffff:10.0.0.1): judge the embedded IPv4 address.
  const dotted = /^(?:::ffff:|::)(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (dotted) return blocked.check(dotted[1], 'ipv4');
  // Hex form (::ffff:a00:1): too easy to get wrong, refuse.
  if (lower.startsWith('::ffff:')) return true;
  return blocked.check(lower, 'ipv6');
}

export type FetchFailure =
  | 'BAD_URL'
  | 'PORT_NOT_ALLOWED'
  | 'BLOCKED_ADDRESS'
  | 'DNS_FAILED'
  | 'TIMEOUT'
  | 'CONNECTION_FAILED'
  | 'TOO_MANY_REDIRECTS';

export class SafeFetchError extends Error {
  constructor(readonly reason: FetchFailure) {
    super(reason);
  }
}

export interface SafeFetchOptions {
  allowedPorts: number[];
  allowPrivate?: boolean;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

export interface SafeFetchResult {
  status: number;
  body: string;
  finalUrl: string;
  redirects: number;
}

async function resolvePublic(
  host: string,
  allowPrivate: boolean,
): Promise<{ address: string; family: 4 | 6 }> {
  const literal = isIP(host);
  const addrs = literal
    ? [{ address: host, family: literal }]
    : await lookup(host, { all: true, verbatim: true }).catch(() => {
        throw new SafeFetchError('DNS_FAILED');
      });
  if (!addrs.length) throw new SafeFetchError('DNS_FAILED');
  // Every address must be public: an attacker controls which one a client would pick.
  if (!allowPrivate && addrs.some((a) => isBlockedAddress(a.address))) {
    throw new SafeFetchError('BLOCKED_ADDRESS');
  }
  return { address: addrs[0].address, family: addrs[0].family === 6 ? 6 : 4 };
}

function requestOnce(
  url: URL,
  pinned: { address: string; family: 4 | 6 },
  deadline: number,
  maxBytes: number,
): Promise<{ status: number; location?: string; body: string }> {
  const client = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(new SafeFetchError('TIMEOUT'));
    const req = client.request(
      url,
      {
        method: 'GET',
        headers: { 'user-agent': 'StepwiseCheck/1.0', accept: '*/*' },
        agent: false,
        // Pin the connection to the validated address. Node may ask for all addresses.
        lookup: (_host, opts, cb) => {
          if ((opts as { all?: boolean }).all) {
            (cb as (e: null, a: { address: string; family: number }[]) => void)(null, [pinned]);
          } else {
            cb(null, pinned.address, pinned.family);
          }
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) {
            chunks.push(c.subarray(0, maxBytes - (size - c.length)));
            res.destroy();
            return;
          }
          chunks.push(c);
        });
        const done = () =>
          resolve({
            status: res.statusCode ?? 0,
            location: res.headers.location,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        res.on('end', done);
        res.on('close', done);
        res.on('error', () => done());
      },
    );
    const timer = setTimeout(() => req.destroy(new SafeFetchError('TIMEOUT')), remaining);
    req.on('error', (e) => {
      clearTimeout(timer);
      reject(e instanceof SafeFetchError ? e : new SafeFetchError('CONNECTION_FAILED'));
    });
    req.on('close', () => clearTimeout(timer));
    req.end();
  });
}

export async function safeFetch(raw: string, o: SafeFetchOptions): Promise<SafeFetchResult> {
  const timeoutMs = o.timeoutMs ?? 5_000;
  const maxBytes = o.maxBytes ?? 64 * 1024;
  const maxRedirects = o.maxRedirects ?? 3;
  const deadline = Date.now() + timeoutMs;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SafeFetchError('BAD_URL');
  }
  for (let redirects = 0; ; redirects++) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new SafeFetchError('BAD_URL');
    if (url.username || url.password) throw new SafeFetchError('BAD_URL');
    const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
    if (!o.allowedPorts.includes(port)) throw new SafeFetchError('PORT_NOT_ALLOWED');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const pinned = await resolvePublic(host, !!o.allowPrivate);
    const res = await requestOnce(url, pinned, deadline, maxBytes);

    const isRedirect = [301, 302, 303, 307, 308].includes(res.status) && res.location;
    if (!isRedirect) return { status: res.status, body: res.body, finalUrl: url.href, redirects };
    if (redirects >= maxRedirects) throw new SafeFetchError('TOO_MANY_REDIRECTS');
    try {
      url = new URL(res.location!, url);
    } catch {
      throw new SafeFetchError('BAD_URL');
    }
  }
}
