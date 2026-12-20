// Pure Smart Auto-Reframe Planner (16:9 <-> 9:16).
// Emits a validated batch of standard Command variants (clip.value, key.set, clip.props)
// so callers can preview or apply reframing through the standard writer pipeline (R1).
import { fieldsFor } from './catalog';
import { type Command, CommandSchema } from './commands';
import type { Props } from './fields';
import { type Clip, PRESET_SIZE, type Preset, type Project } from './model';

export type ReframePlan = {
  targetPreset: Preset;
  commands: Command[];
  warnings: string[];
};

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const roundTo = (value: number, decimals: number): number => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

function clipTemplateId(clip: Clip): string | undefined {
  return clip.kind === 'motion' && clip.component.type === 'template' ? clip.component.id : undefined;
}

/**
 * Compute a validated batch of `clip.value`, `key.set`, and `clip.props` commands that adapts
 * clip positions, scales, font sizes, and panel dimensions from the project's current aspect
 * ratio to `targetPreset` ('16:9' or '9:16'), clamping inside safe margins so nothing clips.
 * Never mutates the project.
 */
export function buildReframeCommands(project: Project, targetPreset: Preset): ReframePlan {
  const warnings: string[] = [];
  if (project.preset === targetPreset) {
    warnings.push(`Project is already in ${targetPreset} preset.`);
    return { targetPreset, commands: [], warnings };
  }

  const target = PRESET_SIZE[targetPreset];
  const scaleX = target.width / project.width;
  const scaleY = target.height / project.height;
  const fitScale = Math.min(scaleX, scaleY);
  const toVertical = targetPreset === '9:16';

  // Keep positions comfortably inside the 45% safe-area threshold enforced by audit.ts.
  const maxSafeX = Math.floor(target.width * 0.42);
  const maxSafeY = Math.floor(target.height * 0.42);
  const maxPanelWidth = Math.floor(target.width * 0.9);
  const maxPanelHeight = Math.floor(target.height * 0.85);

  const trackById = new Map(project.tracks.map((t) => [t.id, t]));
  const commands: Command[] = [];

  const emit = (command: Command) => {
    const parsed = CommandSchema.parse(command);
    commands.push(parsed);
  };

  for (const clip of Object.values(project.clips)) {
    const track = trackById.get(clip.trackId);
    if (!track || track.kind === 'audio') continue;

    const tpl = clipTemplateId(clip);

    // 1. Static x / y channel values (skip full-bleed backgrounds unless offset).
    if (clip.values.x !== undefined) {
      const scaled =
        tpl === 'background' ? 0 : Math.round(clamp(clip.values.x * scaleX, -maxSafeX, maxSafeX));
      if (scaled !== clip.values.x) {
        if (tpl !== 'background' && Math.abs(clip.values.x * scaleX) > maxSafeX) {
          warnings.push(
            `Clamped clip ${clip.id} x from ${Math.round(clip.values.x * scaleX)} to ${scaled} for safe area.`,
          );
        }
        emit({ op: 'clip.value', id: clip.id, channel: 'x', value: scaled });
      }
    }
    if (clip.values.y !== undefined) {
      const scaled =
        tpl === 'background' ? 0 : Math.round(clamp(clip.values.y * scaleY, -maxSafeY, maxSafeY));
      if (scaled !== clip.values.y) {
        if (tpl !== 'background' && Math.abs(clip.values.y * scaleY) > maxSafeY) {
          warnings.push(
            `Clamped clip ${clip.id} y from ${Math.round(clip.values.y * scaleY)} to ${scaled} for safe area.`,
          );
        }
        emit({ op: 'clip.value', id: clip.id, channel: 'y', value: scaled });
      }
    }

    // 2. Keyframed x / y channels.
    if (clip.keys.x && clip.keys.x.length > 0 && tpl !== 'background') {
      for (const k of clip.keys.x) {
        const nextVal = Math.round(clamp(k.value * scaleX, -maxSafeX, maxSafeX));
        if (nextVal !== k.value) {
          emit({ op: 'key.set', id: clip.id, channel: 'x', key: { at: k.at, value: nextVal, ease: k.ease } });
        }
      }
    }
    if (clip.keys.y && clip.keys.y.length > 0 && tpl !== 'background') {
      for (const k of clip.keys.y) {
        const nextVal = Math.round(clamp(k.value * scaleY, -maxSafeY, maxSafeY));
        if (nextVal !== k.value) {
          emit({ op: 'key.set', id: clip.id, channel: 'y', key: { at: k.at, value: nextVal, ease: k.ease } });
        }
      }
    }

    // 3. Static / keyframed scale for media clips (and non-camera motion clips without explicit size props).
    const isMedia = clip.kind === 'video' || clip.kind === 'image';
    if (isMedia) {
      const baseScale = clip.values.scale ?? 1;
      const nextScale = roundTo(clamp(baseScale * fitScale, 0.25, 4), 2);
      if (nextScale !== baseScale) {
        emit({ op: 'clip.value', id: clip.id, channel: 'scale', value: nextScale });
      }
      if (clip.keys.scale && clip.keys.scale.length > 0) {
        for (const k of clip.keys.scale) {
          const nextVal = roundTo(clamp(k.value * fitScale, 0.25, 4), 2);
          if (nextVal !== k.value) {
            emit({
              op: 'key.set',
              id: clip.id,
              channel: 'scale',
              key: { at: k.at, value: nextVal, ease: k.ease },
            });
          }
        }
      }
    }

    // 4. Motion clip props (fontSize, width, height, x, y, originX, originY, padding).
    if (clip.kind !== 'motion') continue;
    const fields = fieldsFor(project, clip.component);
    if (!fields) continue;

    const patch: Props = {};
    const numProp = (name: string): number | undefined => {
      const f = fields[name];
      if (f?.type !== 'number') return undefined;
      const val = Object.hasOwn(clip.props, name) ? clip.props[name] : f.default;
      return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
    };
    const setNumProp = (name: string, raw: number, decimals = 0) => {
      const f = fields[name];
      if (f?.type !== 'number') return;
      const clamped = clamp(roundTo(raw, decimals), f.min, f.max);
      const current = numProp(name);
      if (current !== undefined && clamped !== current) {
        patch[name] = clamped;
      }
    };

    // Font size adaptation: preserve legibility on both presets.
    const fontSize = numProp('fontSize');
    if (fontSize !== undefined) {
      const minReadable = tpl === 'typeText' ? (toVertical ? 44 : 52) : toVertical ? 24 : 26;
      const factor = toVertical ? 0.78 : 1.22;
      const nextFont = Math.max(minReadable, Math.round(fontSize * factor));
      if (nextFont !== fontSize) {
        setNumProp('fontSize', nextFont, 0);
      }
    }

    // Width / height adaptation with safe target bounds.
    const rawWidth = numProp('width');
    const rawHeight = numProp('height');
    if (rawWidth !== undefined && rawWidth > 0) {
      const scaledWidth = rawWidth * scaleX;
      const nextWidth = Math.round(Math.min(scaledWidth, maxPanelWidth));
      if (scaledWidth > maxPanelWidth) {
        warnings.push(`Clamped clip ${clip.id} width to ${maxPanelWidth}px to fit ${targetPreset} frame.`);
      }
      setNumProp('width', nextWidth, 0);
    }
    if (rawHeight !== undefined && rawHeight > 0) {
      // Preserve aspect harmony when shrinking across aspect ratios while clamping to target height.
      const heightFactor = rawWidth !== undefined && rawWidth > 0 ? fitScale : scaleY;
      const scaledHeight = rawHeight * heightFactor;
      const nextHeight = Math.round(Math.min(scaledHeight, maxPanelHeight));
      if (scaledHeight > maxPanelHeight) {
        warnings.push(`Clamped clip ${clip.id} height to ${maxPanelHeight}px to fit ${targetPreset} frame.`);
      }
      setNumProp('height', nextHeight, 0);
    }

    // Prop-level x / y offsets (e.g. uiPanel, appWindow, pill).
    const propX = numProp('x');
    if (propX !== undefined && propX !== 0) {
      const nextX = Math.round(clamp(propX * scaleX, -maxSafeX, maxSafeX));
      if (Math.abs(propX * scaleX) > maxSafeX) {
        warnings.push(`Clamped clip ${clip.id} props.x to ${nextX}px for safe area.`);
      }
      setNumProp('x', nextX, 0);
    }
    const propY = numProp('y');
    if (propY !== undefined && propY !== 0) {
      const nextY = Math.round(clamp(propY * scaleY, -maxSafeY, maxSafeY));
      if (Math.abs(propY * scaleY) > maxSafeY) {
        warnings.push(`Clamped clip ${clip.id} props.y to ${nextY}px for safe area.`);
      }
      setNumProp('y', nextY, 0);
    }

    // Camera pivot offsets.
    const originX = numProp('originX');
    if (originX !== undefined && originX !== 0) {
      setNumProp('originX', Math.round(clamp(originX * scaleX, -maxSafeX, maxSafeX)), 0);
    }
    const originY = numProp('originY');
    if (originY !== undefined && originY !== 0) {
      setNumProp('originY', Math.round(clamp(originY * scaleY, -maxSafeY, maxSafeY)), 0);
    }

    // Padding adaptation.
    const padding = numProp('padding');
    if (padding !== undefined && padding > 0) {
      const nextPadding = Math.round(padding * (toVertical ? 0.75 : 1.25));
      setNumProp('padding', nextPadding, 0);
    }

    if (Object.keys(patch).length > 0) {
      emit({ op: 'clip.props', id: clip.id, patch });
    }
  }

  if (commands.length > 100) {
    warnings.push(
      `Plan contains ${commands.length} commands; apply in batches of at most 100 commands per request.`,
    );
  }

  return { targetPreset, commands, warnings };
}
