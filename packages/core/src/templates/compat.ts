import { type Fields, materializeProps, type Props } from '../fields';

/**
 * Props for a template or builtin clip with every missing key filled in. New clips get the manifest defaults; a
 * clip saved BEFORE a field existed must render exactly as it did then, so a few fields have a legacy value that
 * differs from the default shown to new clips:
 * - pointer `rippleColor`: the stored pointer `color` (the old ring used the pointer colour).
 * - typeText `fontSize`: 64 (the default became 96 for 1080p; clips saved earlier keep their size).
 * All other added fields have defaults that reproduce the old look (no fades, no cursor, bars, no grow).
 * Values that are present always win, so keyed or patched props override these fills.
 */
export function fillTemplateProps(templateId: string, fields: Fields, props: Props): Props {
  const legacy: Props = {};
  if (templateId === 'pointer' && !Object.hasOwn(props, 'rippleColor') && typeof props.color === 'string')
    legacy.rippleColor = props.color;
  if (templateId === 'typeText' && !Object.hasOwn(props, 'fontSize')) legacy.fontSize = 64;
  return { ...materializeProps(fields), ...legacy, ...props };
}
