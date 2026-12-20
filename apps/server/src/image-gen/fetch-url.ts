import type { LookupAddress } from 'node:dns';
import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

export const DOWNLOAD_TIMEOUT_MS = 60_000;

const BLOCKED_V4 = new BlockList();
BLOCKED_V4.addSubnet('0.0.0.0', 8, 'ipv4'); // "this network" / unspecified
BLOCKED_V4.addSubnet('10.0.0.0', 8, 'ipv4'); // RFC 1918 private
BLOCKED_V4.addSubnet('100.64.0.0', 10, 'ipv4'); // RFC 6598 shared / CGNAT
BLOCKED_V4.addSubnet('127.0.0.0', 8, 'ipv4'); // loopback
BLOCKED_V4.addSubnet('169.254.0.0', 16, 'ipv4'); // link-local / metadata
BLOCKED_V4.addSubnet('172.16.0.0', 12, 'ipv4'); // RFC 1918 private
BLOCKED_V4.addSubnet('192.168.0.0', 16, 'ipv4'); // RFC 1918 private
BLOCKED_V4.addSubnet('224.0.0.0', 4, 'ipv4'); // multicast
BLOCKED_V4.addSubnet('240.0.0.0', 4, 'ipv4'); // reserved & broadcast

const BLOCKED_V6 = new BlockList();
BLOCKED_V6.addAddress('::', 'ipv6'); // unspecified
BLOCKED_V6.addAddress('::1', 'ipv6'); // loopback
BLOCKED_V6.addSubnet('64:ff9b:1::', 48, 'ipv6'); // local-use NAT64
BLOCKED_V6.addSubnet('fc00::', 7, 'ipv6'); // unique local (private)
BLOCKED_V6.addSubnet('fe80::', 10, 'ipv6'); // link-local
BLOCKED_V6.addSubnet('fec0::', 10, 'ipv6'); // deprecated site-local
BLOCKED_V6.addSubnet('ff00::', 8, 'ipv6'); // multicast

export type ResolveHost = (hostname: string) => Promise<{ address: string; family: 4 | 6 }[]>;

export type FetchImageUrlOptions = {
  /** Base URL of the configured image endpoint, allowed for `http:` and non-public addresses on the same host. */
  endpointBaseURL?: string;
  /** DNS resolver hook (defaults to `node:dns/promises` `lookup` with `{ all: true, verbatim: true }`). */
  resolve?: ResolveHost;
  maxBytes: number;
  timeoutMs?: number;
};

/** Raised when a URL returned by the image endpoint is disallowed or fails to download. Always maps to 502. */
export class ImageDownloadError extends Error {
  readonly status = 502;
}

function normalizeHost(hostname: string): string {
  return hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '')
    .toLowerCase();
}

function hextetsToIpv4(hi: number, lo: number): string {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

function parseIpv6Hextets(raw: string): number[] | undefined {
  let addr = raw;
  const lastColon = addr.lastIndexOf(':');
  if (lastColon !== -1 && addr.includes('.')) {
    const tail = addr.slice(lastColon + 1);
    if (isIP(tail) !== 4) return undefined;
    const parts = tail.split('.').map(Number);
    const [a = 0, b = 0, c = 0, d = 0] = parts;
    addr = `${addr.slice(0, lastColon)}:${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = addr.split('::');
  if (halves.length > 2) return undefined;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 2 ? missing < 1 : missing !== 0) return undefined;
  const groups = halves.length === 2 ? [...left, ...Array<string>(missing).fill('0'), ...right] : left;
  if (groups.length !== 8) return undefined;
  const out: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(g)) return undefined;
    out.push(Number.parseInt(g, 16));
  }
  return out;
}

/** True when `raw` is a loopback, private, link-local, multicast, unspecified, reserved or invalid IP address. */
export function isBlockedIp(raw: string): boolean {
  const cleaned = raw.replace(/^\[|\]$/g, '');
  if (!cleaned || cleaned.includes('%')) return true;
  const family = isIP(cleaned);
  if (family === 4) return BLOCKED_V4.check(cleaned, 'ipv4');
  if (family === 6) {
    if (BLOCKED_V6.check(cleaned, 'ipv6')) return true;
    const h = parseIpv6Hextets(cleaned);
    if (!h) return true;
    const [h0 = 0, h1 = 0, h2 = 0, h3 = 0, h4 = 0, h5 = 0, h6 = 0, h7 = 0] = h;
    // ::ffff:0:0/96 (IPv4-mapped) or ::/96 (deprecated IPv4-compatible)
    if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && (h5 === 0xffff || h5 === 0)) {
      return BLOCKED_V4.check(hextetsToIpv4(h6, h7), 'ipv4');
    }
    // 64:ff9b::/96 (NAT64)
    if (h0 === 0x0064 && h1 === 0xff9b && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
      return BLOCKED_V4.check(hextetsToIpv4(h6, h7), 'ipv4');
    }
    // 2002::/16 (6to4 embeds IPv4 in hextets 1 and 2)
    if (h0 === 0x2002) {
      return BLOCKED_V4.check(hextetsToIpv4(h1, h2), 'ipv4');
    }
    return false;
  }
  return true;
}

const defaultResolve: ResolveHost = async (hostname) => {
  const records = await dnsLookup(hostname, { all: true, verbatim: true });
  return records.map((r) => ({ address: r.address, family: r.family === 6 ? 6 : 4 }));
};

function parseEndpoint(baseURL: string | undefined): URL | undefined {
  if (!baseURL) return undefined;
  try {
    return new URL(baseURL);
  } catch {
    return undefined;
  }
}

function readStreamBounded(res: IncomingMessage, maxBytes: number, destroyAll: () => void): Promise<Buffer> {
  const lengthHeader = res.headers['content-length'];
  if (lengthHeader !== undefined && Number(lengthHeader) > maxBytes) {
    destroyAll();
    return Promise.reject(new ImageDownloadError('The generated image is larger than 25 MiB.'));
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const fail = (error: ImageDownloadError) => {
      if (settled) return;
      settled = true;
      destroyAll();
      reject(error);
    };
    res.on('data', (chunk: Buffer) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        fail(new ImageDownloadError('The generated image is larger than 25 MiB.'));
        return;
      }
      chunks.push(chunk);
    });
    res.once('end', () => {
      if (settled) return;
      settled = true;
      if (!res.complete) {
        reject(new ImageDownloadError('Could not download the generated image.'));
        return;
      }
      resolve(Buffer.concat(chunks));
    });
    res.once('error', () => fail(new ImageDownloadError('Could not download the generated image.')));
    res.once('aborted', () => fail(new ImageDownloadError('Could not download the generated image.')));
    res.once('close', () => {
      if (!settled && !res.complete) fail(new ImageDownloadError('Could not download the generated image.'));
    });
  });
}

/**
 * Download a generated image URL safely:
 * - Allows only `https:`, or `http:` when targeting the configured `http:` endpoint's own host.
 * - Resolves the hostname once (unless it is an IP literal), rejects any loopback/private/link-local/multicast/
 *   reserved destination unless it is the configured endpoint's own host, and pins the socket lookup to those
 *   validated addresses to prevent DNS rebinding.
 * - Refuses all redirects, enforces `maxBytes` (header and streamed bytes), and enforces `timeoutMs`.
 */
export async function fetchImageUrl(rawUrl: string, options: FetchImageUrlOptions): Promise<Buffer> {
  let target: URL;
  try {
    target = new URL(rawUrl);
  } catch {
    throw new ImageDownloadError('The image endpoint returned an unsupported URL.');
  }
  if (target.username || target.password) {
    throw new ImageDownloadError('The image endpoint returned an unsupported URL.');
  }
  const targetHost = normalizeHost(target.hostname);
  const endpointUrl = parseEndpoint(options.endpointBaseURL);
  const endpointHost = endpointUrl ? normalizeHost(endpointUrl.hostname) : undefined;
  const isEndpointHost = endpointHost !== undefined && targetHost === endpointHost;

  if (target.protocol === 'https:') {
    // Allowed for any host whose resolved addresses pass validation (or the configured endpoint host).
  } else if (target.protocol === 'http:' && isEndpointHost && endpointUrl?.protocol === 'http:') {
    // Plain HTTP is allowed only for the configured HTTP endpoint's own host.
  } else {
    throw new ImageDownloadError('The image endpoint returned an unsupported URL.');
  }

  let addresses: LookupAddress[];
  const literalFamily = isIP(targetHost);
  if (literalFamily === 4 || literalFamily === 6) {
    addresses = [{ address: targetHost, family: literalFamily }];
  } else {
    const resolve = options.resolve ?? defaultResolve;
    try {
      const resolved = await resolve(targetHost);
      addresses = resolved.filter((r) => isIP(r.address) === r.family);
    } catch {
      throw new ImageDownloadError('Could not download the generated image.');
    }
    if (!addresses.length) {
      throw new ImageDownloadError('Could not download the generated image.');
    }
  }

  if (!isEndpointHost && addresses.some((a) => isBlockedIp(a.address))) {
    throw new ImageDownloadError('The image endpoint returned a blocked URL.');
  }

  const lookup: LookupFunction = (_host, opts, cb) => {
    if (opts?.all) {
      cb(null, addresses);
      return;
    }
    const pick = (opts?.family ? addresses.find((a) => a.family === opts.family) : undefined) ?? addresses[0];
    if (!pick) {
      cb(new Error('No validated address available.'), '', 4);
      return;
    }
    cb(null, pick.address, pick.family);
  };

  const timeoutMs = options.timeoutMs ?? DOWNLOAD_TIMEOUT_MS;
  const requestFn = target.protocol === 'https:' ? httpsRequest : httpRequest;
  const port = target.port ? Number(target.port) : target.protocol === 'https:' ? 443 : 80;
  const signal = AbortSignal.timeout(timeoutMs);

  return new Promise<Buffer>((resolve, reject) => {
    let settled = false;
    const req = requestFn(
      {
        protocol: target.protocol,
        hostname: targetHost,
        port,
        path: `${target.pathname}${target.search}`,
        method: 'GET',
        lookup,
        signal,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const destroyAll = () => {
          res.destroy();
          req.destroy();
        };
        if (status >= 300 && status < 400) {
          destroyAll();
          if (!settled) {
            settled = true;
            reject(new ImageDownloadError('The image endpoint returned a redirect, which is not allowed.'));
          }
          return;
        }
        if (status < 200 || status >= 300) {
          destroyAll();
          if (!settled) {
            settled = true;
            reject(new ImageDownloadError('Could not download the generated image.'));
          }
          return;
        }
        readStreamBounded(res, options.maxBytes, destroyAll).then(
          (bytes) => {
            if (!settled) {
              settled = true;
              resolve(bytes);
            }
          },
          (error) => {
            if (!settled) {
              settled = true;
              reject(error);
            }
          },
        );
      },
    );
    req.once('error', () => {
      if (!settled) {
        settled = true;
        reject(new ImageDownloadError('Could not download the generated image.'));
      }
    });
    req.end();
  });
}
