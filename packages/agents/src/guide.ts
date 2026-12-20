import { AGENT_GUIDE_MARKDOWN } from './guide.generated';
import { ToolError } from './tools';

const sections = () => {
  const parts = AGENT_GUIDE_MARKDOWN.split(/^(?=## )/m);
  return parts.slice(1).map((text) => ({ title: /^## (.+)$/m.exec(text)?.[1] ?? '', text: text.trim() }));
};

export function guideTopics(): string[] {
  return sections().map((s) => s.title);
}

/** The whole guide, or the section whose title contains `topic` (case-insensitive). */
export function guideRead(topic?: string): { topic: string | null; topics: string[]; markdown: string } {
  const topics = guideTopics();
  if (!topic?.trim()) return { topic: null, topics, markdown: AGENT_GUIDE_MARKDOWN };
  const t = topic.trim().toLowerCase();
  const hit = sections().find((s) => s.title.toLowerCase().includes(t));
  if (!hit) throw new ToolError(`Unknown guide topic "${topic}". Topics: ${topics.join(', ')}.`);
  return { topic: hit.title, topics, markdown: hit.text };
}
