import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { publicClient } from './index';

interface FakeRpc {
  url: string;
  hits: () => number;
  close: () => Promise<void>;
}

/** A tiny JSON-RPC server: answers eth_chainId with 0x7a69 (31337), or fails every request with HTTP 500. */
async function fakeRpc(mode: 'healthy' | 'broken'): Promise<FakeRpc> {
  let hits = 0;
  const server: Server = createServer((req, res) => {
    hits += 1;
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      if (mode === 'broken') {
        res.writeHead(500).end('boom');
        return;
      }
      const { id } = JSON.parse(body) as { id: number };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id, result: '0x7a69' }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    hits: () => hits,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const open: FakeRpc[] = [];
async function start(mode: 'healthy' | 'broken') {
  const rpc = await fakeRpc(mode);
  open.push(rpc);
  return rpc;
}
afterEach(async () => {
  await Promise.all(open.splice(0).map((r) => r.close()));
});

describe('publicClient (fallback transport)', () => {
  it('uses the first RPC when it is healthy and leaves the others untouched', async () => {
    const first = await start('healthy');
    const second = await start('healthy');
    const client = publicClient(31337, { rpcUrls: [first.url, second.url] });
    expect(await client.getChainId()).toBe(31337);
    expect(first.hits()).toBeGreaterThan(0);
    expect(second.hits()).toBe(0);
  });

  it('falls back to the next RPC when the first one fails', async () => {
    const broken = await start('broken');
    const healthy = await start('healthy');
    const client = publicClient(31337, { rpcUrls: [broken.url, healthy.url] });
    expect(await client.getChainId()).toBe(31337);
    expect(broken.hits()).toBeGreaterThan(1); // retried (retryCount 2) before giving up on it
    expect(healthy.hits()).toBe(1);
  });

  it('fails only when every RPC fails', async () => {
    const a = await start('broken');
    const b = await start('broken');
    const client = publicClient(31337, { rpcUrls: [a.url, b.url] });
    await expect(client.getChainId()).rejects.toThrow();
  });

  it("defaults to the chain's own RPC list", () => {
    const client = publicClient(1990);
    expect(client.chain.id).toBe(1990);
    expect(client.chain.rpcUrls.default.http).toHaveLength(5);
  });
});
