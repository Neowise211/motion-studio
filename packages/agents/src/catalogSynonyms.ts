// Semantic synonym expansion and relevance scoring for `catalog_search`.
// Keeps natural-language queries (e.g. "mouse click", "hand drawn circle",
// "audio equalizer", "zoom into UI") matched to the right built-in templates.

export type SearchableManifest = {
  id: string;
  name: string;
  category: string;
  tags: readonly string[];
  description: string;
  fields?: Record<string, { label?: string | undefined; description?: string | undefined }>;
  examples?: readonly { title: string }[];
};

export type ExpandedQuery = {
  exact: string[];
  expanded: string[];
};

type ConceptGroup = {
  /** Canonical template or built-in ids ordered by primary relevance for this concept. */
  targets: readonly string[];
  /** Bidirectional synonyms, intent words, and common alternate phrases (lowercase). */
  terms: readonly string[];
};

const STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'of',
  'to',
  'in',
  'into',
  'onto',
  'on',
  'for',
  'with',
  'at',
  'by',
  'from',
  'as',
  'is',
  'are',
  'be',
  'my',
  'our',
  'your',
  'this',
  'that',
  'it',
  'its',
  'some',
  'show',
  'make',
  'add',
  'use',
]);

const IRREGULAR_SINGULARS: Record<string, string> = {
  people: 'person',
  indices: 'index',
  matrices: 'matrix',
  boxes: 'box',
  checkboxes: 'checkbox',
  badges: 'badge',
  faces: 'face',
  classes: 'class',
  statuses: 'status',
  focuses: 'focus',
  ellipses: 'ellipse',
  radii: 'radius',
  waves: 'wave',
  images: 'image',
  lines: 'line',
  titles: 'title',
  subtitles: 'subtitle',
  headlines: 'headline',
  circles: 'circle',
  underlines: 'underline',
  scribbles: 'scribble',
  panels: 'panel',
  shapes: 'shape',
  styles: 'style',
  pages: 'page',
  moves: 'move',
  frames: 'frame',
  corners: 'corner',
  tones: 'tone',
  pictures: 'picture',
  dialogues: 'dialogue',
  messages: 'message',
  toggles: 'toggle',
  ripples: 'ripple',
  voices: 'voice',
  phrases: 'phrase',
  quotes: 'quote',
  profiles: 'profile',
  examples: 'example',
  stories: 'story',
  entries: 'entry',
  overlays: 'overlay',
};

const PRESERVE_TRAILING_S = new Set([
  'focus',
  'status',
  'canvas',
  'class',
  'glass',
  'less',
  'pass',
  'mass',
  'lens',
  'bus',
  'plus',
  'ios',
  'fps',
  'css',
  'svg',
  'tsx',
  'png',
  'its',
  'this',
  'his',
  'has',
  'was',
  'yes',
]);

/**
 * Curated bidirectional synonym & motion-design concept map.
 * Targets are listed with the primary canonical template id first.
 */
const CONCEPT_GROUPS: readonly ConceptGroup[] = [
  {
    targets: ['pointer'],
    terms: ['cursor', 'mouse', 'click', 'pointer', 'waypoint', 'ripple', 'demo', 'hover', 'tap', 'drag'],
  },
  {
    targets: ['scribble'],
    terms: [
      'circle',
      'underline',
      'highlight',
      'handdrawn',
      'hand drawn',
      'annotate',
      'annotation',
      'scribble',
      'marker',
      'pencil',
      'sketch',
      'doodle',
      'draw',
      'ring',
      'loop',
      'stroke',
    ],
  },
  {
    targets: ['typeText'],
    terms: [
      'text',
      'headline',
      'title',
      'typing',
      'typewriter',
      'kinetic',
      'caption',
      'subtitle',
      'typography',
      'stagger',
      'kinetic text',
      'word effect',
      'glitch',
      'shimmer',
      'bounce',
    ],
  },
  {
    targets: ['waveform'],
    terms: [
      'audio',
      'bar',
      'equalizer',
      'eq',
      'voice',
      'music',
      'sound',
      'wave',
      'waveform',
      'visualizer',
      'visualiser',
      'spectrum',
      'frequency',
      'beat',
    ],
  },
  {
    targets: ['uiPanel', 'appWindow'],
    terms: [
      'window',
      'modal',
      'dialog',
      'dialogue',
      'panel',
      'ui',
      'card',
      'chat',
      'message',
      'menu',
      'toolbar',
      'interface',
      'popup',
      'popover',
      'sidebar',
      'drawer',
      'sheet',
      'dropdown',
      'ui panel',
    ],
  },
  {
    targets: ['appWindow', 'uiPanel'],
    terms: ['app window', 'desktop', 'browser', 'mockup', 'screenshot', 'screen', 'viewport', 'window frame'],
  },
  {
    targets: ['camera'],
    terms: [
      'zoom',
      'pan',
      'focus',
      'dolly',
      'blur',
      'tilt',
      'camera',
      'move',
      'zoom in',
      'zoom out',
      'push in',
      'pull out',
      'ken burns',
      'motion blur',
      'closeup',
      'close up',
    ],
  },
  {
    targets: ['posterArt'],
    terms: [
      'cover',
      'poster',
      'spiral',
      'art',
      'artwork',
      'vortex',
      'magazine',
      'procedural',
      'print',
      'poster art',
    ],
  },
  {
    targets: ['halftone'],
    terms: ['dot', 'reveal', 'dotswipe', 'dot swipe', 'halftone', 'dot matrix', 'stipple', 'dot reveal'],
  },
  {
    targets: ['pill'],
    terms: ['badge', 'tag', 'chip', 'button', 'pill', 'toggle', 'status', 'lozenge'],
  },
  {
    targets: ['avatar', 'avatarStack', 'speakingIndicator'],
    terms: [
      'person',
      'profile',
      'face',
      'speaker',
      'avatar',
      'user',
      'portrait',
      'headshot',
      'initial',
      'profile picture',
      'profile pic',
    ],
  },
  {
    targets: ['avatarStack', 'avatar'],
    terms: ['avatar stack', 'team', 'collaborator', 'group', 'member', 'crew', 'stack'],
  },
  {
    targets: ['speakingIndicator', 'avatar', 'waveform'],
    terms: [
      'speaking',
      'talking',
      'talk',
      'speaker',
      'mic',
      'microphone',
      'speech',
      'voice indicator',
      'active speaker',
      'talking indicator',
    ],
  },
  {
    targets: ['checkbox'],
    terms: ['check', 'checkbox', 'todo', 'to do', 'task', 'list', 'checklist', 'tick', 'task list'],
  },
  {
    targets: ['background'],
    terms: ['bg', 'backdrop', 'gradient', 'solid', 'background', 'fill', 'color', 'colour', 'wallpaper'],
  },
  {
    targets: ['imageCard'],
    terms: ['image card', 'photo', 'picture', 'snapshot', 'polaroid', 'thumbnail', 'framed photo'],
  },
  {
    targets: ['icon'],
    terms: ['icon', 'glyph', 'symbol', 'pictogram', 'emoji', 'ui icon'],
  },
  {
    targets: ['cropMarks'],
    terms: ['crop', 'crop mark', 'registration', 'bleed', 'corner', 'trim mark', 'print mark'],
  },
  {
    targets: ['shape'],
    terms: [
      'shape',
      'rectangle',
      'rect',
      'rounded rectangle',
      'ellipse',
      'oval',
      'band',
      'overlay',
      'dim',
      'divider',
      'split screen',
    ],
  },
  {
    targets: ['lowerThird'],
    terms: ['lower third', 'chyron', 'name bar', 'name tag', 'credit', 'role bar'],
  },
  {
    targets: ['counter'],
    terms: ['counter', 'number', 'count', 'count up', 'metric', 'stat', 'kpi', 'statistic', 'tally'],
  },
  {
    targets: ['quote'],
    terms: ['quote', 'quotation', 'testimonial', 'pull quote', 'citation'],
  },
  {
    targets: ['endCard'],
    terms: ['end card', 'outro', 'closing', 'cta', 'call to action', 'end screen', 'finale'],
  },
  {
    targets: ['title'],
    terms: ['intro', 'opener', 'opening', 'main title', 'hero title'],
  },
];

const compact = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '');

const splitRawWords = (value: string): string[] =>
  value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** Normalizes a single lowercase alphanumeric token with conservative singularization. */
export function stemToken(raw: string): string {
  const token = compact(raw);
  if (!token) return '';
  const irregular = IRREGULAR_SINGULARS[token];
  if (irregular) return irregular;
  if (token.length <= 3 || PRESERVE_TRAILING_S.has(token)) return token;
  if (token.endsWith('ies') && token.length > 4) return `${token.slice(0, -3)}y`;
  if (token.endsWith('ches') || token.endsWith('shes') || token.endsWith('xes')) {
    return token.slice(0, -2);
  }
  if (token.endsWith('s') && !token.endsWith('ss') && !token.endsWith('us') && !token.endsWith('is')) {
    return token.slice(0, -1);
  }
  return token;
}

const normalizePhrase = (value: string): string => {
  const tokens = splitRawWords(value).map(stemToken).filter(Boolean);
  const filtered = tokens.filter((t) => !STOPWORDS.has(t));
  return (filtered.length ? filtered : tokens).join(' ');
};

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

type IndexedGroup = {
  targetIds: string[];
  targetIdSet: Set<string>;
  primaryTargetId: string;
  normalizedTerms: string[];
  termSet: Set<string>;
  compactTermSet: Set<string>;
};

const INDEXED_GROUPS: IndexedGroup[] = CONCEPT_GROUPS.map((group) => {
  const targetIds = group.targets.map(compact);
  const normalizedTerms = unique(group.terms.map(normalizePhrase).filter(Boolean));
  const compactTerms = unique(group.terms.map(compact).filter(Boolean));
  return {
    targetIds,
    targetIdSet: new Set(targetIds),
    primaryTargetId: targetIds[0] ?? '',
    normalizedTerms,
    termSet: new Set([...normalizedTerms, ...targetIds]),
    compactTermSet: new Set([...compactTerms, ...targetIds]),
  };
});

function collectQueryPhrases(exact: string[]): string[] {
  const phrases: string[] = [...exact];
  for (let i = 0; i + 1 < exact.length; i++) {
    phrases.push(`${exact[i]} ${exact[i + 1]}`);
    phrases.push(`${exact[i]}${exact[i + 1]}`);
  }
  for (let i = 0; i + 2 < exact.length; i++) {
    phrases.push(`${exact[i]} ${exact[i + 1]} ${exact[i + 2]}`);
  }
  return unique(phrases);
}

/**
 * Tokenizes a natural-language query into normalized exact terms and bidirectionally
 * expanded synonym/concept terms (all lowercase, stripped of punctuation, singularized).
 */
export function expandQueryTerms(query: string): ExpandedQuery {
  const rawTokens = splitRawWords(query).map(stemToken).filter(Boolean);
  if (!rawTokens.length) return { exact: [], expanded: [] };

  const withoutStopwords = rawTokens.filter((t) => !STOPWORDS.has(t));
  const exact = unique(withoutStopwords.length ? withoutStopwords : rawTokens);
  const exactSet = new Set(exact);
  const rawPhrases = collectQueryPhrases(rawTokens);
  const phrases = unique([...collectQueryPhrases(exact), ...rawPhrases]);

  const primaryTargets: string[] = [];
  const secondaryTargets: string[] = [];
  const synonymWords: string[] = [];

  for (const group of INDEXED_GROUPS) {
    const matched = phrases.some((p) => group.termSet.has(p) || group.compactTermSet.has(p));
    if (!matched) continue;

    for (let i = 0; i < group.targetIds.length; i++) {
      const target = group.targetIds[i] as string;
      if (i === 0) primaryTargets.push(target);
      else secondaryTargets.push(target);
    }
    for (const term of group.normalizedTerms) {
      for (const word of term.split(' ')) {
        synonymWords.push(word);
      }
    }
  }

  const expanded = unique([...primaryTargets, ...secondaryTargets, ...synonymWords]).filter(
    (term) => !exactSet.has(term),
  );
  return { exact, expanded };
}

function toWordSet(text: string): Set<string> {
  return new Set(splitRawWords(text).map(stemToken).filter(Boolean));
}

function matchedCanonicalRank(idNorm: string, phrases: string[]): number {
  let best = 0;
  for (const group of INDEXED_GROUPS) {
    if (!group.targetIdSet.has(idNorm)) continue;
    const hit = phrases.some((p) => group.termSet.has(p) || group.compactTermSet.has(p));
    if (!hit) continue;
    const score = group.primaryTargetId === idNorm ? 14 : 10;
    if (score > best) best = score;
  }
  return best;
}

function phraseMatchesGroup(idNorm: string, phrase: string): number {
  for (const group of INDEXED_GROUPS) {
    if (!group.targetIdSet.has(idNorm)) continue;
    if (group.termSet.has(phrase) || group.compactTermSet.has(phrase)) {
      return group.primaryTargetId === idNorm ? 14 : 10;
    }
  }
  return 0;
}

/**
 * Scores a template or built-in manifest against normalized exact and expanded query terms.
 * Ranking tiers: exact ID match > title/tag exact match > synonym match > description match.
 */
export function scoreTemplateMatch(
  manifest: SearchableManifest,
  exactTerms: readonly string[],
  expandedTerms: readonly string[],
): number {
  if (!exactTerms.length && !expandedTerms.length) return 1;

  const exactNorm = exactTerms.map(stemToken).filter(Boolean);
  const expandedNorm = expandedTerms.map(stemToken).filter(Boolean);
  const exactSet = new Set(exactNorm);
  const expandedSet = new Set(expandedNorm.filter((t) => !exactSet.has(t)));

  const idNorm = compact(manifest.id);
  const idWords = splitRawWords(manifest.id).map(stemToken).filter(Boolean);
  const idWordSet = new Set(idWords);

  const nameNorm = compact(manifest.name);
  const nameWordSet = toWordSet(manifest.name);

  const tagWordSet = new Set<string>();
  const tagCompactSet = new Set<string>();
  const tagWords: string[] = [];
  for (const tag of manifest.tags) {
    const c = compact(tag);
    if (c) tagCompactSet.add(c);
    for (const w of splitRawWords(tag).map(stemToken).filter(Boolean)) {
      if (!tagWordSet.has(w)) {
        tagWordSet.add(w);
        tagWords.push(w);
      }
    }
  }

  const catSet = toWordSet(manifest.category);
  const descSet = toWordSet(manifest.description);
  const exampleSet = toWordSet((manifest.examples ?? []).map((e) => e.title).join(' '));
  const fieldText = Object.entries(manifest.fields ?? {})
    .map(([key, f]) => `${key} ${f.label ?? ''} ${f.description ?? ''}`)
    .join(' ');
  const fieldSet = toWordSet(fieldText);

  let total = 0;
  let exactMatchedCount = 0;
  let bestNonFieldHit = 0;

  for (let i = 0; i < exactNorm.length; i++) {
    const term = exactNorm[i] as string;
    let bestField = 0;
    let secondaryHits = 0;

    if (idNorm === term || (idWords.length === 1 && idWords[0] === term)) {
      bestField = 50;
    } else if (idWordSet.has(term)) {
      bestField = 18;
    } else if (term.length >= 3 && idNorm.includes(term)) {
      bestField = 10;
    }

    if (nameWordSet.has(term) || nameNorm === term) {
      if (bestField >= 18) secondaryHits += 1;
      else bestField = 18;
    } else if (term.length >= 3 && nameNorm.includes(term)) {
      if (bestField >= 8) secondaryHits += 1;
      else bestField = 8;
    }

    if (tagWordSet.has(term) || tagCompactSet.has(term)) {
      if (bestField >= 16) secondaryHits += 1;
      else bestField = 16;
    } else if (term.length >= 3 && tagWords.some((w) => w.startsWith(term))) {
      bestField = Math.max(bestField, 6);
    }

    if (catSet.has(term)) {
      bestField = Math.max(bestField, 8);
    }
    if (descSet.has(term)) {
      if (bestField >= 5) secondaryHits += 1;
      else bestField = 5;
    }
    if (exampleSet.has(term)) {
      bestField = Math.max(bestField, 4);
    }
    const nonFieldBest = bestField;
    if (fieldSet.has(term)) {
      bestField = Math.max(bestField, 2);
    }

    if (nonFieldBest > bestNonFieldHit) bestNonFieldHit = nonFieldBest;

    const canonicalForTerm = phraseMatchesGroup(idNorm, term);
    if (bestField > 0 || canonicalForTerm > 0) {
      if (nonFieldBest >= 4 || canonicalForTerm > 0) {
        exactMatchedCount += 1;
      }
      total += bestField;
      if (secondaryHits > 0) total += Math.min(2, secondaryHits);
      if (i === 0 && (nonFieldBest >= 16 || canonicalForTerm >= 14)) {
        total += 8;
      }
    }
  }

  // Exact bigram/trigram phrase match on id, name, or tags (e.g. "hand drawn" -> tag "hand-drawn").
  const phrases = collectQueryPhrases(exactNorm);
  for (let i = 0; i + 1 < exactNorm.length; i++) {
    const bigramCompact = `${exactNorm[i]}${exactNorm[i + 1]}`;
    if (idNorm === bigramCompact) {
      total += 16;
      bestNonFieldHit = Math.max(bestNonFieldHit, 16);
    } else if (nameNorm === bigramCompact) {
      total += 10;
      bestNonFieldHit = Math.max(bestNonFieldHit, 10);
    } else if (tagCompactSet.has(bigramCompact)) {
      total += 8;
      bestNonFieldHit = Math.max(bestNonFieldHit, 8);
    }
  }

  // Concept canonical target boost (14 for primary target, 10 for secondary).
  // Bounded so synonym inflation cannot drown out exact ID/title/tag matches.
  let canonicalBoost = matchedCanonicalRank(idNorm, phrases);
  if (canonicalBoost === 0 && expandedSet.has(idNorm)) {
    canonicalBoost = 12;
  }
  total += canonicalBoost;

  // Expanded synonym match on non-ID fields, capped and skipped when already canonically matched
  // so tag-heavy entries do not inflate above focused intent matches.
  let bestExpandedField = 0;
  if (canonicalBoost === 0) {
    for (const term of expandedSet) {
      if (term === idNorm) continue;
      if (idWordSet.has(term)) bestExpandedField = Math.max(bestExpandedField, 10);
      else if (nameWordSet.has(term) || tagWordSet.has(term) || tagCompactSet.has(term)) {
        bestExpandedField = Math.max(bestExpandedField, 9);
      } else if (catSet.has(term)) {
        bestExpandedField = Math.max(bestExpandedField, 6);
      } else if (descSet.has(term)) {
        bestExpandedField = Math.max(bestExpandedField, 3);
      }
    }
  }
  total += bestExpandedField;

  // Avoid false positives like "zzzz-nothing" matching field boilerplate ("scales to nothing")
  // when other query terms do not match anywhere on the manifest.
  if (
    exactMatchedCount < exactNorm.length &&
    bestNonFieldHit === 0 &&
    canonicalBoost === 0 &&
    bestExpandedField === 0
  ) {
    return 0;
  }

  // Multi-term coverage bonus rewards entries satisfying more of the user's intent.
  if (exactNorm.length > 1 && exactMatchedCount > 1) {
    total += 8 * (exactMatchedCount - 1);
  }

  return total;
}
