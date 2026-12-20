import type { TemplateManifest } from './types';

export const LOTTIE_PRESET_VALUES = [
  'checkBurst',
  'loadingOrbit',
  'sparklePop',
  'pulseRings',
  'custom',
] as const;

export const lottieClip: TemplateManifest = {
  id: 'lottieClip',
  name: 'Lottie Clip',
  description:
    'A pure TypeScript, zero-network, frame-driven Bodymovin/Lottie v5 SVG player. Supports shape layers (gr, el, rc, sr, sh, fl, st, tm trim paths), solid layers, parenting, cubic-bezier keyframes, 4 built-in presets, speed/loop controls, optional tint override, and safe validation with a fallback badge on invalid JSON.',
  category: 'Shapes',
  defaultDurationInFrames: 90,
  tags: [
    'lottie',
    'bodymovin',
    'vector',
    'json',
    'animation',
    'icon',
    'check',
    'spinner',
    'sparkle',
    'pulse',
    'trim path',
  ],
  fields: {
    preset: {
      type: 'enum',
      values: [...LOTTIE_PRESET_VALUES],
      default: 'checkBurst',
      label: 'Preset',
      description:
        'Built-in vector animation preset, or custom to parse and render the lottieJson payload safely.',
    },
    lottieJson: {
      type: 'text',
      default: '',
      maxLength: 512,
      multiline: true,
      label: 'Lottie JSON',
      description:
        'Custom Bodymovin/Lottie v5 JSON used when preset is custom (strictly validated; up to 512 chars in project props).',
    },
    speed: {
      type: 'number',
      min: 0.1,
      max: 8,
      step: 0.1,
      default: 1,
      label: 'Speed',
      description: 'Playback speed multiplier relative to the Lottie frame rate.',
    },
    loop: {
      type: 'boolean',
      default: true,
      label: 'Loop',
      description: 'Wrap playback smoothly between ip and op when true, or hold the final frame when false.',
    },
    tintColor: {
      type: 'text',
      default: '',
      maxLength: 32,
      multiline: false,
      label: 'Tint colour',
      description:
        'Optional #rrggbb color override applied to rendered fills and strokes. Leave empty for original colors.',
    },
    width: {
      type: 'number',
      min: 16,
      max: 4000,
      step: 1,
      default: 360,
      label: 'Width (px)',
      description: 'Rendered SVG width in frame pixels.',
    },
    height: {
      type: 'number',
      min: 16,
      max: 4000,
      step: 1,
      default: 360,
      label: 'Height (px)',
      description: 'Rendered SVG height in frame pixels.',
    },
    x: {
      type: 'number',
      min: -3000,
      max: 3000,
      step: 1,
      default: 0,
      label: 'X offset (px)',
      description: 'Horizontal shift from the frame centre in pixels.',
    },
    y: {
      type: 'number',
      min: -3000,
      max: 3000,
      step: 1,
      default: 0,
      label: 'Y offset (px)',
      description: 'Vertical shift from the frame centre in pixels.',
    },
  },
  examples: [
    {
      title: 'Checkmark confirmation burst',
      props: { preset: 'checkBurst', loop: false, width: 320, height: 320 },
    },
    {
      title: 'Dual orbiting loader tinted cyan',
      props: { preset: 'loadingOrbit', speed: 1.4, tintColor: '#22d3ee', width: 280, height: 280 },
    },
    {
      title: 'Staggered sparkle pop accent',
      props: { preset: 'sparklePop', speed: 1, loop: true, width: 300, height: 300 },
    },
    {
      title: 'Compact custom Lottie solid layer',
      props: {
        preset: 'custom',
        lottieJson:
          '{"fr":30,"ip":0,"op":60,"w":200,"h":200,"layers":[{"ty":1,"sw":120,"sh":120,"sc":"#6366f1","ks":{"a":{"a":0,"k":[60,60]},"p":{"a":0,"k":[100,100]},"r":{"a":1,"k":[{"t":0,"s":[0],"e":[90]},{"t":60,"s":[90]}]}}}]}',
      },
    },
  ],
};
