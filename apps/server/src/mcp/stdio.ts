#!/usr/bin/env -S node --import tsx
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { API_PORT } from '@motion-studio/core';

const dir = process.env.MOTION_STUDIO_HOME ?? join(homedir(), '.motion-studio');
const token = process.env.MOTION_STUDIO_MCP_TOKEN ?? (await readFile(join(dir, 'token'), 'utf8')).trim();
const port = Number(process.env.MOTION_STUDIO_PORT ?? API_PORT);
const http = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
  requestInit: { headers: { authorization: `Bearer ${token}` }, redirect: 'error' },
});
const stdio = new StdioServerTransport();
http.onmessage = (message) => void stdio.send(message);
stdio.onmessage = (message) => {
  void http.send(message).catch(() => {
    if ('id' in message && message.id != null)
      void stdio.send({
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32603, message: 'Motion Studio MCP request failed.' },
      });
  });
};
process.stdin.once('end', () => void http.close());
await http.start();
await stdio.start();
