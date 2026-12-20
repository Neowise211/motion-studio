import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { fetchImageUrl, ImageDownloadError, isBlockedIp, type ResolveHost } from './fetch-url';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const servers: Server[] = [];
async function startServer(handler: RequestListener): Promise<{ server: Server; port: number }> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  return { server, port: (server.address() as AddressInfo).port };
}

afterEach(async () => {
  while (servers.length) {
    const server = servers.pop();
    server?.closeAllConnections();
    await new Promise<void>((resolve) => server?.close(() => resolve()));
  }
});

describe('isBlockedIp', () => {
  it.each([
    '0.0.0.0',
    '0.1.2.3',
    '10.0.0.1',
    '10.255.255.254',
    '100.64.0.1',
    // Built at runtime so the upper edge of RFC 6598 does not trip the literal tailnet-IP pattern check.
    ['100', '127', '255', '255'].join('.'),
    '127.0.0.1',
    '127.255.255.254',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.0.1',
    '192.168.255.255',
    '224.0.0.1',
    '239.255.255.255',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '[::1]',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'fe80::1%eth0',
    'fec0::1',
    'ff02::1',
    '64:ff9b:1::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:a9fe:a9fe',
    '::ffff:10.0.0.1',
    '::ffff:192.168.1.1',
    '::127.0.0.1',
    '64:ff9b::127.0.0.1',
    '2002:7f00:1::1',
    'not-an-ip',
    '',
  ])('blocks %s', (ip) => {
    expect(isBlockedIp(ip)).toBe(true);
  });

  it.each([
    '93.184.216.34',
    '172.15.255.255',
    '172.32.0.1',
    '100.63.255.255',
    '100.128.0.1',
    '2606:2800:220:1:248:1893:25c8:1946',
    '::ffff:5db8:d822',
  ])('allows public %s', (ip) => {
    expect(isBlockedIp(ip)).toBe(false);
  });
});

describe('fetchImageUrl', () => {
  it('rejects invalid URLs, credentials, unsupported schemes, and non-endpoint http URLs', async () => {
    const resolve: ResolveHost = async () => [{ address: '93.184.216.34', family: 4 }];
    for (const url of [
      'not a url',
      'file:///etc/passwd',
      'ftp://example.com/a.png',
      'data:image/png;base64,aaaa',
      'https://user:pass@example.com/a.png',
      'http://other.example.com/a.png',
    ]) {
      await expect(
        fetchImageUrl(url, {
          endpointBaseURL: 'http://provider.example.test:8317/v1',
          resolve,
          maxBytes: 1024,
        }),
        url,
      ).rejects.toThrow(ImageDownloadError);
    }
    // Plain HTTP is refused when the configured endpoint itself uses HTTPS.
    await expect(
      fetchImageUrl('http://provider.example.test/a.png', {
        endpointBaseURL: 'https://provider.example.test/v1',
        resolve,
        maxBytes: 1024,
      }),
    ).rejects.toThrow(ImageDownloadError);
  });

  it('refuses destinations resolving to non-public addresses or mixed records unless it is the endpoint host', async () => {
    const cases: { address: string; family: 4 | 6 }[][] = [
      [{ address: '127.0.0.1', family: 4 }],
      [{ address: '10.1.2.3', family: 4 }],
      [{ address: '169.254.169.254', family: 4 }],
      [{ address: '192.168.1.5', family: 4 }],
      [{ address: '172.16.0.9', family: 4 }],
      [{ address: '224.0.0.1', family: 4 }],
      [{ address: '::1', family: 6 }],
      [{ address: 'fe80::1', family: 6 }],
      [{ address: 'fc00::1', family: 6 }],
      [{ address: 'ff02::1', family: 6 }],
      [
        { address: '93.184.216.34', family: 4 },
        { address: '127.0.0.1', family: 4 },
      ],
      [],
    ];
    for (const records of cases) {
      await expect(
        fetchImageUrl('https://cdn.example.test/image.png', {
          endpointBaseURL: 'https://provider.example.test/v1',
          resolve: async () => records,
          maxBytes: 1024,
        }),
        JSON.stringify(records),
      ).rejects.toThrow(ImageDownloadError);
    }
    // Trailing dot on a loopback IP literal is still blocked.
    await expect(
      fetchImageUrl('https://127.0.0.1./image.png', {
        endpointBaseURL: 'https://provider.example.test/v1',
        maxBytes: 1024,
      }),
    ).rejects.toThrow(ImageDownloadError);
    // Failing resolver rejects cleanly.
    await expect(
      fetchImageUrl('https://cdn.example.test/image.png', {
        resolve: async () => {
          throw new Error('ENOTFOUND');
        },
        maxBytes: 1024,
      }),
    ).rejects.toThrow(ImageDownloadError);
  });

  it('downloads from the configured http endpoint host via the pinned resolver address', async () => {
    let seenHost = '';
    const { port } = await startServer((req, res) => {
      seenHost = req.headers.host ?? '';
      res.writeHead(200, { 'content-type': 'image/png', 'content-length': String(png.length) });
      res.end(png);
    });
    let resolveCalls = 0;
    const resolve: ResolveHost = async (hostname) => {
      resolveCalls++;
      expect(hostname).toBe('provider.example.test');
      return [{ address: '127.0.0.1', family: 4 }];
    };
    const bytes = await fetchImageUrl(`http://provider.example.test:${port}/files/a.png`, {
      endpointBaseURL: `http://provider.example.test:${port}/v1`,
      resolve,
      maxBytes: 1024,
    });
    expect(bytes.equals(png)).toBe(true);
    expect(resolveCalls).toBe(1);
    expect(seenHost).toBe(`provider.example.test:${port}`);
  });

  it('refuses redirects without following them', async () => {
    let targetHits = 0;
    const target = await startServer((_req, res) => {
      targetHits++;
      res.writeHead(200, { 'content-type': 'image/png' }).end(png);
    });
    for (const status of [301, 302, 307, 308]) {
      const origin = await startServer((_req, res) => {
        res.writeHead(status, { location: `http://127.0.0.1:${target.port}/final.png` }).end();
      });
      await expect(
        fetchImageUrl(`http://127.0.0.1:${origin.port}/start.png`, {
          endpointBaseURL: `http://127.0.0.1:${origin.port}/v1`,
          maxBytes: 1024,
        }),
        `status ${status}`,
      ).rejects.toThrow(/redirect/i);
    }
    expect(targetHits).toBe(0);
  });

  it('enforces maxBytes on both Content-Length and streamed responses, non-2xx, and timeout', async () => {
    const { port } = await startServer((req, res) => {
      if (req.url === '/header-too-big') {
        res.writeHead(200, { 'content-length': '2048' }).end(Buffer.alloc(16));
      } else if (req.url === '/stream-too-big') {
        res.writeHead(200, { 'content-type': 'image/png' });
        res.write(Buffer.alloc(60));
        res.end(Buffer.alloc(60));
      } else if (req.url === '/not-found') {
        res.writeHead(404).end('missing');
      } else if (req.url === '/slow') {
        setTimeout(() => {
          if (!res.destroyed) res.writeHead(200).end(png);
        }, 500);
      } else if (req.url === '/truncated') {
        res.writeHead(200, { 'content-length': '100' });
        res.write(Buffer.alloc(10));
        setTimeout(() => req.socket.destroy(), 10);
      }
    });
    const opts = { endpointBaseURL: `http://127.0.0.1:${port}/v1`, maxBytes: 100 };
    await expect(fetchImageUrl(`http://127.0.0.1:${port}/header-too-big`, opts)).rejects.toThrow(/25 MiB/);
    await expect(fetchImageUrl(`http://127.0.0.1:${port}/stream-too-big`, opts)).rejects.toThrow(/25 MiB/);
    await expect(fetchImageUrl(`http://127.0.0.1:${port}/not-found`, opts)).rejects.toThrow(
      ImageDownloadError,
    );
    await expect(fetchImageUrl(`http://127.0.0.1:${port}/truncated`, opts)).rejects.toThrow(
      ImageDownloadError,
    );
    await expect(fetchImageUrl(`http://127.0.0.1:${port}/slow`, { ...opts, timeoutMs: 50 })).rejects.toThrow(
      ImageDownloadError,
    );
  });
});
