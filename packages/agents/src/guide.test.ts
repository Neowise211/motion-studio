import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { guideRead, guideTopics } from './guide';
import { AGENT_GUIDE_MARKDOWN } from './guide.generated';

const guidePath = fileURLToPath(new URL('../../../docs/agent-guide.md', import.meta.url));

describe('agent guide taste & self-critique playbook', () => {
  it('stays in sync with docs/agent-guide.md', () => {
    const markdown = readFileSync(guidePath, 'utf8');
    expect(AGENT_GUIDE_MARKDOWN).toBe(markdown);
    expect(guideRead().markdown).toBe(markdown);
    expect(guideRead().topic).toBeNull();
  });

  it('exposes the taste, self-critique, template-first, and pacing topics', () => {
    const topics = guideTopics();
    expect(topics).toEqual(
      expect.arrayContaining([
        'Workflow',
        'Visual taste defaults (16:9 & 9:16)',
        'Mandatory visual self-critique playbook',
        'Template-first workflow',
        'Pacing and rhythm',
        'Recipes',
      ]),
    );
  });

  it('returns the visual taste defaults section with sizing, safe areas, shadows, and contrast', () => {
    const res = guideRead('taste');
    expect(res.topic).toBe('Visual taste defaults (16:9 & 9:16)');
    expect(res.markdown).toMatch(/^## Visual taste defaults \(16:9 & 9:16\)/);
    expect(res.markdown).toMatch(/96–112 px/);
    expect(res.markdown).toMatch(/64–76 px/);
    expect(res.markdown).toMatch(/30–38 px/);
    expect(res.markdown).toMatch(/16:9/);
    expect(res.markdown).toMatch(/9:16/);
    expect(res.markdown).toMatch(/4\.5:1/);
    expect(res.markdown).toMatch(/elevation shadows/i);
    expect(res.markdown).toMatch(/cramped flat boxes/i);
  });

  it('returns the mandatory self-critique playbook for critique/playbook queries', () => {
    for (const query of ['critique', 'self-critique', 'PLAYBOOK']) {
      const res = guideRead(query);
      expect(res.topic).toBe('Mandatory visual self-critique playbook');
      expect(res.markdown).toMatch(/project_audit/);
      expect(res.markdown).toMatch(/visual_critique/);
      expect(res.markdown).toMatch(/frame_preview/);
      expect(res.markdown).toMatch(/2–3 polish passes/);
      expect(res.markdown).toMatch(/mobile thumbnail/i);
      expect(res.markdown).toMatch(/backOut/);
      expect(res.markdown).toMatch(/easeInOut/);
      expect(res.markdown).toMatch(/elasticOut/);
    }
  });

  it('returns the template-first workflow and pacing & rhythm sections', () => {
    const template = guideRead('template');
    expect(template.topic).toBe('Template-first workflow');
    expect(template.markdown).toMatch(/catalog_search/);
    expect(template.markdown).toMatch(/monolithic/i);

    const pacing = guideRead('pacing');
    expect(pacing.topic).toBe('Pacing and rhythm');
    expect(pacing.markdown).toMatch(/1\.5–3\.5 s/);
    expect(pacing.markdown).toMatch(/audio_sync_plan/);
    expect(guideRead('rhythm').topic).toBe('Pacing and rhythm');
  });

  it('lists all topics when asked for an unknown topic', () => {
    expect(() => guideRead('missing-topic')).toThrow(/Visual taste defaults/);
    expect(() => guideRead('missing-topic')).toThrow(/Mandatory visual self-critique playbook/);
  });
});
