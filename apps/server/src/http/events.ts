import type { ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import type { ProjectStore, Publish } from '../projects/store';

export function events(app: FastifyInstance) {
  const listeners = new Map<string, Set<ServerResponse>>();
  app.addHook('preClose', async () => {
    for (const group of listeners.values()) for (const client of group) client.end();
  });
  const publish: Publish = (id, event) => {
    const group = listeners.get(id);
    if (!group) return;
    const data = `data: ${JSON.stringify(event)}\n\n`;
    for (const client of group) {
      if (client.writableNeedDrain) client.destroy();
      else client.write(data);
    }
  };
  function register(store: ProjectStore) {
    app.get<{ Params: { projectId: string } }>('/api/projects/:projectId/events', async (request, reply) => {
      const { projectId } = request.params;
      await store.get(projectId);
      reply.hijack();
      const client = reply.raw;
      const group = listeners.get(projectId) ?? new Set<ServerResponse>();
      listeners.set(projectId, group);
      group.add(client);
      client.once('close', () => {
        group.delete(client);
        if (!group.size) listeners.delete(projectId);
      });
      client.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      });
      client.write(': connected\n\n');
    });
  }
  return { publish, register };
}
