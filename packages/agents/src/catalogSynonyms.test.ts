import { describe, expect, it } from 'vitest';
import { expandQueryTerms, type SearchableManifest, scoreTemplateMatch, stemToken } from './catalogSynonyms';

describe('stemToken', () => {
  it('normalizes plurals and preserves trailing-s base words', () => {
    expect(stemToken('Cursors')).toBe('cursor');
    expect(stemToken('clicks')).toBe('click');
    expect(stemToken('checkboxes')).toBe('checkbox');
    expect(stemToken('people')).toBe('person');
    expect(stemToken('badges')).toBe('badge');
    expect(stemToken('entries')).toBe('entry');
    expect(stemToken('focus')).toBe('focus');
    expect(stemToken('status')).toBe('status');
    expect(stemToken('canvas')).toBe('canvas');
  });
});

describe('expandQueryTerms', () => {
  it('returns empty arrays for blank or punctuation-only queries', () => {
    expect(expandQueryTerms('')).toEqual({ exact: [], expanded: [] });
    expect(expandQueryTerms('   !!! ---  ')).toEqual({ exact: [], expanded: [] });
  });

  it('lowercases, strips punctuation, singularizes, and expands synonyms', () => {
    const result = expandQueryTerms('Cursors!! & Clicks');
    expect(result.exact).toEqual(['cursor', 'click']);
    expect(result.expanded).toContain('pointer');
    expect(result.expanded).toContain('mouse');
    for (const term of result.exact) {
      expect(result.expanded).not.toContain(term);
    }
  });

  it('expands bidirectionally from template id to synonyms', () => {
    const result = expandQueryTerms('pointer');
    expect(result.exact).toEqual(['pointer']);
    expect(result.expanded).toEqual(expect.arrayContaining(['cursor', 'mouse', 'click']));
  });

  it('drops stopwords while preserving fallback for stopword-only queries', () => {
    expect(expandQueryTerms('zoom into the UI').exact).toEqual(['zoom', 'ui']);
    expect(expandQueryTerms('the').exact).toEqual(['the']);
  });

  it('handles multi-word and compound concept phrases', () => {
    expect(expandQueryTerms('hand drawn circle').expanded).toContain('scribble');
    expect(expandQueryTerms('handdrawn').expanded).toContain('scribble');
    expect(expandQueryTerms('dotswipe').expanded).toContain('halftone');
    expect(expandQueryTerms('task list').expanded).toContain('checkbox');
    expect(expandQueryTerms('call to action').expanded).toContain('endcard');
  });

  it('leaves unknown terms unexpanded', () => {
    expect(expandQueryTerms('zzzz-nothing')).toEqual({ exact: ['zzzz', 'nothing'], expanded: [] });
  });
});

describe('scoreTemplateMatch', () => {
  const base: SearchableManifest = {
    id: 'demoWidget',
    name: 'Widget Sample',
    category: 'Effects',
    tags: ['alpha'],
    description: 'Contains omega inside the description.',
  };

  it('returns 1 for an empty query', () => {
    expect(scoreTemplateMatch(base, [], [])).toBe(1);
  });

  it('returns 0 when no exact or expanded terms match', () => {
    expect(scoreTemplateMatch(base, ['zzzz'], [])).toBe(0);
  });

  it('ranks exact ID > title > tag > synonym > description', () => {
    const exactId = scoreTemplateMatch(
      { ...base, id: 'pulse', name: 'Other', tags: [], description: '' },
      ['pulse'],
      [],
    );
    const titleMatch = scoreTemplateMatch(
      { ...base, id: 'other', name: 'Pulse', tags: [], description: '' },
      ['pulse'],
      [],
    );
    const tagMatch = scoreTemplateMatch(
      { ...base, id: 'other', name: 'Other', tags: ['pulse'], description: '' },
      ['pulse'],
      [],
    );
    const synonymMatch = scoreTemplateMatch(
      { ...base, id: 'other', name: 'Other', tags: ['heartbeat'], description: '' },
      ['pulse'],
      ['heartbeat'],
    );
    const descMatch = scoreTemplateMatch(
      { ...base, id: 'other', name: 'Other', tags: [], description: 'Adds a soft pulse effect.' },
      ['pulse'],
      [],
    );

    expect(exactId).toBeGreaterThan(titleMatch);
    expect(titleMatch).toBeGreaterThan(tagMatch);
    expect(tagMatch).toBeGreaterThan(synonymMatch);
    expect(synonymMatch).toBeGreaterThan(descMatch);
    expect(descMatch).toBeGreaterThan(0);
  });

  it('rewards matching multiple exact query terms over a single term', () => {
    const manifest: SearchableManifest = {
      id: 'sample',
      name: 'App Window',
      category: 'Interface',
      tags: ['desktop', 'window'],
      description: 'Mock desktop frame.',
    };
    const both = scoreTemplateMatch(manifest, ['app', 'window'], []);
    const one = scoreTemplateMatch(manifest, ['app', 'unrelated'], []);
    expect(both).toBeGreaterThan(one);
  });

  it('supports expanded-only matches via explicit expandedTerms', () => {
    const score = scoreTemplateMatch(base, ['nonexistent'], ['alpha']);
    expect(score).toBeGreaterThan(0);
  });
});
