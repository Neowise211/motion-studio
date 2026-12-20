import {
  type AgentInfo,
  type Asset,
  type Batch,
  type BeatPulseChannel,
  type BeatPulsePreset,
  type ChatBodySchema,
  type Command,
  type CreateProjectBodySchema,
  ErrorResponseSchema,
  type Project,
  ProjectResponseSchema,
  type Proposal,
  type ProposeInput,
  type ServerEvent,
  ServerEventSchema,
  type UndoBodySchema,
} from '@motion-studio/core';
import type { z } from 'zod';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function request(path: string, init?: RequestInit) {
  const response = await fetch(path, init);
  if (!response.ok) {
    const result = ErrorResponseSchema.safeParse(await response.json().catch(() => null));
    throw new ApiError(
      response.status,
      result.success ? result.data.error.message : `Request failed (HTTP ${response.status})`,
      result.success ? result.data.error.code : undefined,
    );
  }
  return response;
}

async function json<T>(path: string, body?: unknown): Promise<T> {
  const response = await request(path, body === undefined ? undefined : post(body));
  return response.json();
}
function post(body: unknown): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}
const projects = '/api/projects';
const projectPath = (id: string) => `${projects}/${encodeURIComponent(id)}`;
type RevisionRequest = z.infer<typeof UndoBodySchema>;
type Ack = { revision: number };
type Summary = Pick<Project, 'id' | 'name' | 'preset' | 'revision'> & { updatedAt: string };
export const health = () => json<{ ok: boolean; name: string }>('/api/health');
export const listProjects = () => json<{ projects: Summary[] }>(projects);
export const createProject = async (body: z.infer<typeof CreateProjectBodySchema>) =>
  ProjectResponseSchema.parse(await json(projects, body));
export const getProject = async (id: string) => ProjectResponseSchema.parse(await json(projectPath(id)));
export const edits = (body: Batch) => json<Ack>(`${projectPath(body.projectId)}/edits`, body);
export const undo = (id: string, body: RevisionRequest) => json<Ack>(`${projectPath(id)}/undo`, body);
export const redo = (id: string, body: RevisionRequest) => json<Ack>(`${projectPath(id)}/redo`, body);
export async function importAsset(id: string, file: File): Promise<Ack & { asset: Asset }> {
  const response = await request(`${projectPath(id)}/assets?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    body: file,
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
  });
  return response.json();
}
export const elevenLabsSettings = () => json<{ configured: boolean }>('/api/settings/elevenlabs');
export const updateElevenLabsSettings = (apiKey?: string) =>
  json<{ configured: boolean }>('/api/settings/elevenlabs', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(apiKey ? { apiKey } : {}),
  });
export const elevenLabsVoices = () =>
  json<{ voices: { voiceId: string; name: string }[] }>('/api/elevenlabs/voices');
export const generateAudio = (
  id: string,
  body: {
    kind: 'speech' | 'sound' | 'music';
    text?: string;
    prompt?: string;
    voiceId?: string;
    duration?: number;
    modelId?: string;
    stability?: number;
    similarityBoost?: number;
  },
) => json<{ asset: Asset; revision: number }>(`${projectPath(id)}/audio/generate`, body);
export type ImageSize = '1024x1024' | '1024x1536' | '1536x1024' | 'auto';
export type AppSettings = { imageModel: string | null; endpointConfigured: boolean };
export const appSettings = () => json<AppSettings>('/api/settings');
export const updateImageModel = async (imageModel: string | null): Promise<AppSettings> =>
  (
    await request('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageModel }),
    })
  ).json();
export const imageModels = () =>
  json<{ models: string[]; configured: boolean }>('/api/settings/image-models');
export const generateImage = (id: string, body: { prompt: string; size: ImageSize; model?: string }) =>
  json<{ asset: Asset; revision: number }>(`${projectPath(id)}/images/generate`, body);
export const assetUrl = (id: string, assetId: string) =>
  `${projectPath(id)}/assets/${encodeURIComponent(assetId)}`;
export const assetBytes = async (id: string, assetId: string) =>
  (await request(assetUrl(id, assetId))).blob();
export type AudioPeaks = { values: Uint8Array; perSecond: number };
export const assetPeaks = async (id: string, assetId: string): Promise<AudioPeaks> => {
  const response = await request(`${assetUrl(id, assetId)}/peaks?v=2`);
  const perSecond = Number(response.headers.get('X-Peaks-Per-Second'));
  if (!Number.isFinite(perSecond) || perSecond <= 0) throw new Error('Invalid waveform rate');
  return { values: new Uint8Array(await response.arrayBuffer()), perSecond };
};
export const createProposal = (body: ProposeInput) =>
  json<{ proposal: Proposal }>(`${projectPath(body.projectId)}/proposals`, body);
export const listProposals = (id: string) => json<{ proposals: Proposal[] }>(`${projectPath(id)}/proposals`);
const proposalPath = (id: string, key: string) => `${projectPath(id)}/proposals/${encodeURIComponent(key)}`;
export const proposalCandidate = (id: string, key: string) =>
  json<{ project: Project; baseRevision: number }>(`${proposalPath(id, key)}/candidate`);
export const applyProposal = (id: string, key: string, body: RevisionRequest) =>
  json<Ack>(`${proposalPath(id, key)}/apply`, body);
export const rejectProposal = (id: string, key: string) =>
  json<{ proposal: Proposal }>(`${proposalPath(id, key)}/reject`, {});
export const agents = () => json<{ agents: AgentInfo[] }>('/api/agents');
export const chat = (id: string, body: z.infer<typeof ChatBodySchema>) =>
  json<{ runId: string }>(`${projectPath(id)}/chat`, body);
type ChatRun = {
  runId: string;
  status: 'running' | 'done' | 'error' | 'cancelled';
  text: string;
  proposalIds: string[];
  error?: string;
};
const runPath = (id: string, key: string) => `${projectPath(id)}/chat/${encodeURIComponent(key)}`;
export const chatStatus = (id: string, key: string) => json<ChatRun>(runPath(id, key));
export const cancelChat = (id: string, key: string) =>
  json<{ ok: boolean }>(`${runPath(id, key)}/cancel`, {});
export const framePreview = async (
  id: string,
  body: { frame: number; scale?: number; proposalId?: string },
) => (await request(`${projectPath(id)}/frame`, post(body))).blob();
export const startExport = (id: string, body: RevisionRequest & { format: 'mp4' }) =>
  json<{ jobId: string }>(`${projectPath(id)}/exports`, body);
type ExportStatus = Omit<Extract<ServerEvent, { type: 'export' }>, 'type' | 'jobId'>;
export const exportStatus = (id: string, key: string) =>
  json<ExportStatus>(`${projectPath(id)}/exports/${encodeURIComponent(key)}`);
export function subscribe(id: string, receive: (event: ServerEvent) => void, sync: () => void) {
  const stream = new EventSource(`${projectPath(id)}/events`);
  // Catch changes between the initial GET and connection, including each reconnect.
  stream.onopen = sync;
  stream.onmessage = ({ data }) => {
    let payload: unknown;
    try {
      payload = JSON.parse(data);
    } catch {
      sync();
      return;
    }
    const event = ServerEventSchema.safeParse(payload);
    if (event.success) receive(event.data);
    else sync();
  };
  return () => stream.close();
}

export const assetBeats = (id: string, assetId: string) =>
  json<{ bpm: number; beats: number[]; onsets: number[] }>(`${assetUrl(id, assetId)}/beats`);

export type AudioSyncPlanRequest = {
  audioAssetId: string;
  clipIds: string[];
  mode: 'pulse' | 'snap' | 'markers';
  preset?: BeatPulsePreset;
  intensity?: number;
  everyNthBeat?: number;
  channel?: BeatPulseChannel;
  maxShiftFrames?: number;
  snapEnd?: boolean;
  beatsPerBar?: number;
};

export type AudioSyncPlanResponse = {
  bpm: number;
  beats: number[];
  beatSeconds: number[];
  commands: Command[];
  summary: {
    mode: 'pulse' | 'snap' | 'markers';
    audioAssetId: string;
    bpm: number;
    beatCount: number;
    commandCount: number;
    clipCount: number;
    exceedsBatchLimit: boolean;
    description: string;
  };
};

export const audioSyncPlan = (id: string, body: AudioSyncPlanRequest) =>
  json<AudioSyncPlanResponse>(`${projectPath(id)}/audio-sync/plan`, body);
