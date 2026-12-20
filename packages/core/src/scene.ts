// The inert element tree a generated component returns for one frame. Produced inside the sandbox, validated by
// trusted code (`validateSceneTree` in packages/sandbox), then turned into React elements by packages/motion.
// Owner: lane G (generation).

export const SCENE_TAGS = [
  'AbsoluteFill',
  'div',
  'span',
  'b',
  'strong',
  'em',
  'i',
  'small',
  'mark',
  'p',
  'h1',
  'h2',
  'h3',
  'ul',
  'ol',
  'li',
  'br',
  'hr',
  'section',
  'header',
  'footer',
  'article',
  'img',
  'svg',
  'g',
  'rect',
  'circle',
  'ellipse',
  'line',
  'path',
  'polygon',
  'polyline',
  'text',
  'linearGradient',
  'radialGradient',
  'stop',
  'defs',
  'mask',
  'clipPath',
  'pattern',
  'filter',
  'feGaussianBlur',
  'feDropShadow',
  'feColorMatrix',
  'feOffset',
  'feBlend',
  'feComposite',
  'feTurbulence',
  'feDisplacementMap',
  'feMorphology',
  'feFlood',
  'feMerge',
  'feMergeNode',
  'symbol',
  'use',
] as const;
export type SceneTag = (typeof SCENE_TAGS)[number];

export type SceneNode = {
  type: SceneTag;
  /** Validated attributes. `style` is a flat record of allowed CSS properties. `src` on img is `asset:<id>`. */
  props: Record<string, string | number | boolean | Record<string, string | number>>;
  children: (SceneNode | string | number)[];
};

/**
 * Limits (ADR-005). Per clip sample, and aggregate across all generated clips in one composition frame.
 * "Nodes" counts SceneNode objects (elements) only. Text and number children are not nodes; their total length per
 * clip is capped by maxTextLength. A tree with exactly maxNodesPerClip elements is valid, one more is rejected.
 */
export const SCENE_LIMITS = {
  maxSourceBytes: 32 * 1024,
  maxOutputBytesPerClip: 64 * 1024,
  maxNodesPerClip: 512,
  maxDepth: 24,
  maxTextLength: 2000,
  maxNodesPerFrame: 2560,
  maxOutputBytesPerFrame: 1024 * 1024,
  /** Wall-clock deadline for the scene's own code in one clip sample (the trusted prelude is not counted). */
  sampleDeadlineMs: 50,
  /** Aggregate wall-clock budget for all generated clips in one composition frame, prelude included. */
  frameBudgetMs: 250,
  memoryBytes: 16 * 1024 * 1024,
  stackBytes: 96 * 1024,
} as const;

/** Input a generated scene receives for each frame. `frame` is the SOURCE frame (unified clock). */
export type SceneInput = {
  frame: number;
  duration: number;
  fps: number;
  width: number;
  height: number;
  props: Record<string, string | number | boolean>;
};
