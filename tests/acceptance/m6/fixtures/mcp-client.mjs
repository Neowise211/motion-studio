// Minimal MCP Streamable HTTP client for the fake CLIs (no dependencies). LOCKED test fixture.
// Handles both JSON and SSE response bodies.
export function createMcpClient(url, authorization) {
  let id = 0;
  let sessionId;
  async function rpc(method, params, notify = false) {
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization,
    };
    if (sessionId) headers['mcp-session-id'] = sessionId;
    const body = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: ++id, method, params };
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    const sid = res.headers.get('mcp-session-id');
    if (sid) sessionId = sid;
    if (notify) return null;
    if (!res.ok) throw new Error(`MCP HTTP ${res.status}: ${await res.text()}`);
    const text = await res.text();
    const type = res.headers.get('content-type') ?? '';
    let msg;
    if (type.includes('text/event-stream')) {
      const lines = text.split('\n').filter((l) => l.startsWith('data:'));
      msg = lines.map((l) => JSON.parse(l.slice(5))).find((m) => m.id === body.id);
    } else {
      msg = JSON.parse(text);
    }
    if (msg.error) throw new Error(`MCP error: ${JSON.stringify(msg.error)}`);
    return msg.result;
  }
  return {
    async initialize() {
      await rpc('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'fake-cli', version: '0.0.0' },
      });
      await rpc('notifications/initialized', {}, true);
    },
    listTools: () => rpc('tools/list', {}),
    async call(name, args) {
      const result = await rpc('tools/call', { name, arguments: args });
      const text = result.content?.find((c) => c.type === 'text')?.text;
      return { result, data: result.structuredContent ?? (text ? JSON.parse(text) : undefined) };
    },
  };
}

/** Find the projectId the editor put in the prompt (`prj_...`). */
export function projectIdFrom(prompt) {
  const m = /prj_[A-Za-z0-9-]+/.exec(prompt);
  if (!m) throw new Error('no projectId in prompt');
  return m[0];
}

/** Read the timeline, then propose one title clip with the given text, appended after the last clip on the first
 * overlay track (so it never overlaps earlier edits). */
export async function proposeTitle(client, projectId, text) {
  const { data: snap } = await client.call('timeline_read', { projectId });
  const overlay = snap.tracks.find((t) => t.kind === 'overlay');
  const end = Object.values(snap.clips)
    .filter((c) => c.trackId === overlay.id)
    .reduce((max, c) => Math.max(max, c.start + c.length), 0);
  const { data: res } = await client.call('edit_propose', {
    projectId,
    expectedRevision: snap.revision,
    requestId: `req_${Math.random().toString(36).slice(2)}`,
    rationale: `Add a title: ${text}`,
    commands: [
      {
        op: 'clip.add',
        clip: {
          id: `clip_${Math.random().toString(36).slice(2)}`,
          kind: 'motion',
          trackId: overlay.id,
          start: end,
          length: 90,
          component: { type: 'builtin', id: 'title' },
          props: { text },
          designDurationInFrames: 90,
        },
      },
    ],
  });
  return res;
}

export async function readStdin() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data;
}
