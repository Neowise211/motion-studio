import { type AgentInfo, newId, type Proposal, type ServerEvent } from '@motion-studio/core';
import { useEffect, useRef, useState } from 'react';
import { useEditor } from '../state/store';
import './chat.css';

type Turn = {
  runId: string;
  prompt: string;
  label: string;
  provider: string;
  text: string;
  tools: string[];
  status: string;
  error?: string;
};
type Status = Pick<Turn, 'text' | 'status' | 'error'>;
async function api<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(
    url,
    body === undefined
      ? {}
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message ?? 'Request failed.');
  return data;
}

type Attached = { name: string; size: number; preview: string };
const IMAGE = /^image\/(png|jpeg|webp|gif)$/;
const MAX_IMAGES = 8;

export function ChatPanel() {
  const id = useEditor((s) => s.project?.id);
  return id ? (
    <Chat key={id} projectId={id} />
  ) : (
    <div className="ms-chat">Open a project to start chatting.</div>
  );
}
function Chat({ projectId }: { projectId: string }) {
  const root = `/api/projects/${projectId}`;
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [provider, setProvider] = useState('');
  const agent = agents.find((a) => a.id === provider);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState('');
  const [files, setFiles] = useState<Attached[]>([]);
  const [uploading, setUploading] = useState(0);
  const picker = useRef<HTMLInputElement>(null);
  const preview = useEditor((s) => s.previewProposal);
  const setPreview = useEditor((s) => s.setPreviewProposal);
  const active = turns.find((t) => t.status === 'running');
  const log = useRef<HTMLDivElement>(null);
  const early = useRef(new Map<string, string[]>());
  const last = turns.at(-1);
  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    const stream = new EventSource(`${root}/events`);
    let disposed = false;
    const report = (e: Error) => {
      if (!disposed) setError(e.message);
    };
    api<{ agents: AgentInfo[] }>('/api/agents')
      .then(({ agents }) => {
        if (disposed) return;
        setAgents(agents);
        setProvider(agents.find((a) => a.available)?.id ?? agents[0]?.id ?? '');
      })
      .catch(report);
    let version = 0;
    function reload() {
      const started = version;
      api<{ proposals: Proposal[] }>(`${root}/proposals`)
        .then((data) => {
          if (disposed) return;
          if (started !== version) return reload();
          setProposals(data.proposals.reverse());
          const active = useEditor.getState().previewProposal;
          if (active && !data.proposals.some((p) => p.id === active.id && p.status === 'pending'))
            setPreview(null);
        })
        .catch(report);
    }
    refresh.current = reload;
    reload();
    stream.onopen = reload;
    stream.onmessage = (e) => {
      const event: ServerEvent = JSON.parse(e.data);
      if (event.type === 'proposal') {
        version++;
        const p = event.proposal;
        const removed = new Set(event.removedIds);
        const active = useEditor.getState().previewProposal;
        setProposals((list) => [...list.filter((item) => item.id !== p.id && !removed.has(item.id)), p]);
        if (active && (removed.has(active.id) || (p.status !== 'pending' && active.id === p.id)))
          setPreview(null);
        return;
      }
      if (!('runId' in event)) return;
      if (event.type === 'chat.tool') {
        const names = early.current.get(event.runId) ?? [];
        early.current.set(event.runId, [...names, event.name + (event.ok === false ? ' ×' : '')]);
      }
      setTurns((list) =>
        list.map((t) => {
          if (t.runId !== event.runId || t.status !== 'running') return t;
          if (event.type === 'chat.text') return { ...t, text: t.text + event.delta };
          if (event.type === 'chat.tool') return { ...t, tools: early.current.get(t.runId) ?? [] };
          return t;
        }),
      );
    };
    return () => {
      disposed = true;
      stream.close();
    };
  }, [root, setPreview]);
  // Reconcile fast completions and missed SSE messages after reconnect.
  const running = active?.runId;
  useEffect(() => {
    if (!running) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const { text, status, error } = await api<Status>(`${root}/chat/${running}`);
        if (disposed) return;
        if (status !== 'running') {
          setTurns((list) => list.map((t) => (t.runId === running ? { ...t, status, text, error } : t)));
          return;
        }
      } catch (e) {
        if (!disposed) setError((e as Error).message);
      }
      if (!disposed) timer = setTimeout(check, 750);
    }
    void check();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [root, running]);
  useEffect(() => {
    if (log.current && (last || proposals.length)) log.current.scrollTop = log.current.scrollHeight;
  }, [last, proposals]);
  // Reference images are uploaded right away and kept in the project data dir, not as project assets.
  async function attach(list: Iterable<File>) {
    const images = [...list].filter((f) => IMAGE.test(f.type));
    if (!images.length) return;
    setError('');
    for (const file of images.slice(0, Math.max(0, MAX_IMAGES - files.length))) {
      setUploading((n) => n + 1);
      try {
        const response = await fetch(`${root}/attachments?name=${encodeURIComponent(file.name || 'image')}`, {
          method: 'POST',
          headers: { 'content-type': file.type },
          body: file,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message ?? 'Upload failed.');
        setFiles((f) => [...f, { name: data.name, size: data.size, preview: URL.createObjectURL(file) }]);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }
  function drop(item: Attached) {
    URL.revokeObjectURL(item.preview);
    // Delete the stored draft so no agent can read it later.
    void fetch(`${root}/attachments/${encodeURIComponent(item.name)}`, { method: 'DELETE' }).catch(() => {});
    setFiles((f) => f.filter((x) => x !== item));
  }
  async function send(prompt: string) {
    if (!agent?.available || !prompt.trim() || sending || active || uploading) return;
    setSending(true);
    setError('');
    try {
      const { runId } = await api<{ runId: string }>(`${root}/chat`, {
        provider,
        prompt,
        ...(files.length ? { attachments: files.map((f) => f.name) } : {}),
      });
      setTurns((list) => [
        ...list,
        {
          runId,
          prompt,
          provider,
          label: agent.label,
          text: '',
          status: 'running',
          tools: early.current.get(runId) ?? [],
        },
      ]);
      setDraft('');
      for (const f of files) URL.revokeObjectURL(f.preview);
      setFiles([]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }
  async function decide(p: Proposal, action: 'apply' | 'reject' | 'rebase') {
    const project = useEditor.getState().project;
    if (!project || project.id !== projectId) return;
    setBusy(p.id);
    setError('');
    try {
      const result = await api<{ proposal: Proposal }>(
        `${root}/proposals/${p.id}/${action}`,
        action === 'reject' ? {} : { expectedRevision: project.revision, requestId: newId('req') },
      );
      if (useEditor.getState().project?.id !== projectId) return;
      if (preview?.id === p.id) setPreview(null);
      setProposals((list) => list.map((item) => (item.id === p.id ? result.proposal : item)));
      if (action !== 'reject') {
        const created = p.commands.flatMap((c) =>
          c.op === 'clip.add' ? [c.clip.id] : c.op === 'clip.split' ? [c.rightId] : [],
        );
        useEditor.getState().select(created);
      }
    } catch (e) {
      setError((e as Error).message);
      refresh.current();
    } finally {
      setBusy('');
    }
  }
  function card(p: Proposal) {
    const count = p.changedIds.filter((id) => id.startsWith('clip_')).length;
    const showing = preview?.id === p.id;
    const turn = turns.find((t) => t.runId === p.runId);
    return (
      <article key={p.id} className="ms-offer">
        <header>
          <strong>
            {count} {count === 1 ? 'clip' : 'clips'} changed
          </strong>
          <span>{showing ? 'Previewing' : p.status}</span>
        </header>
        <p>{p.rationale}</p>
        {p.status === 'pending' && (
          <div className="ms-actions">
            <button type="button" aria-pressed={showing} onClick={() => setPreview(showing ? null : p)}>
              {showing ? 'End preview' : 'Preview'}
            </button>
            <button
              type="button"
              className="ms-send"
              disabled={!!busy}
              onClick={() => void decide(p, 'apply')}
            >
              Apply
            </button>
            <button type="button" disabled={!!busy} onClick={() => void decide(p, 'reject')}>
              Reject
            </button>
          </div>
        )}
        {p.status === 'stale' && (
          <>
            <p>{p.error?.message}</p>
            <button type="button" disabled={!!busy} onClick={() => void decide(p, 'rebase')}>
              Rebase and apply
            </button>
            {turn && (
              <button
                type="button"
                disabled={!!active || sending || provider !== turn.provider}
                onClick={() => void send(turn.prompt)}
              >
                Re-read and retry
              </button>
            )}
          </>
        )}
      </article>
    );
  }
  return (
    <section className="ms-chat" aria-label="Agent chat">
      <header>
        <strong>Agent chat</strong>
        <select
          aria-label="Agent"
          value={provider}
          disabled={sending || !!active}
          onChange={(e) => setProvider(e.target.value)}
        >
          {agents.map((a) => (
            <option key={a.id} value={a.id} disabled={!a.available}>
              {a.label}
              {a.available ? '' : ' · unavailable'}
            </option>
          ))}
        </select>
      </header>
      <div ref={log} role="log" className="ms-messages">
        {!turns.length && !proposals.length && (
          <div className="ms-help">
            <strong>What would you like to edit?</strong>
            <p>Review each proposal before it changes your timeline.</p>
            <button type="button" onClick={() => setDraft('Make a 3-scene intro')}>
              Make a 3-scene intro
            </button>
          </div>
        )}
        {proposals.filter((p) => !turns.some((t) => t.runId === p.runId)).map(card)}
        {turns.map((t) => (
          <div key={t.runId}>
            <p className="ms-prompt">{t.prompt}</p>
            <strong>{t.label}</strong>
            <div className="ms-actions">
              {[...new Set(t.tools)].map((name) => (
                <code key={name}>{name}</code>
              ))}
            </div>
            <p>{t.error || t.text || (t.status === 'running' ? 'Reading timeline…' : t.status)}</p>
            {proposals.filter((p) => p.runId === t.runId).map(card)}
          </div>
        ))}
      </div>
      {error && <div role="alert">{error}</div>}
      <form
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void attach(e.dataTransfer.files);
        }}
        onSubmit={(e) => {
          e.preventDefault();
          void send(draft);
        }}
      >
        <small>Pending proposals are kept across server restarts.</small>
        <textarea
          aria-label="Message"
          rows={2}
          placeholder="Describe an edit…"
          maxLength={8000}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={(e) => {
            const images = [...e.clipboardData.files].filter((f) => IMAGE.test(f.type));
            if (!images.length) return;
            e.preventDefault();
            void attach(images);
          }}
        />
        {(files.length > 0 || uploading > 0) && (
          <ul className="ms-attachments" aria-label="Attached reference images">
            {files.map((f) => (
              <li key={f.name}>
                <img src={f.preview} alt={f.name} />
                <span>{f.name}</span>
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => drop(f)}>
                  ×
                </button>
              </li>
            ))}
            {uploading > 0 && <li>Uploading…</li>}
          </ul>
        )}
        <input
          ref={picker}
          type="file"
          hidden
          multiple
          accept="image/png,image/jpeg,image/webp,image/gif"
          aria-label="Attach reference images"
          onChange={(e) => {
            void attach(e.target.files ?? []);
            e.target.value = '';
          }}
        />
        <footer>
          <span>{agent?.reason ?? agent?.destination ?? 'Checking agents…'}</span>
          <button
            type="button"
            aria-label="Attach image"
            disabled={files.length >= MAX_IMAGES}
            onClick={() => picker.current?.click()}
          >
            Attach image
          </button>
          {active ? (
            <button
              type="button"
              onClick={() =>
                void api(`${root}/chat/${active.runId}/cancel`, {}).catch((e) => setError(e.message))
              }
            >
              Cancel
            </button>
          ) : (
            <button
              className="ms-send"
              type="submit"
              disabled={!agent?.available || !draft.trim() || sending || uploading > 0}
            >
              Send
            </button>
          )}
        </footer>
      </form>
    </section>
  );
}
