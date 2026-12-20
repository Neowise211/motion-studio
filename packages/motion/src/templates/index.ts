// React components of the extensible template library. Manifests (ids, fields) live in
// packages/core/src/templates/; each entry here must use exactly the manifest's id and fields. Owner: lane F.
import { TEMPLATE_CATALOG } from '@motion-studio/core';
import type { ComponentType } from 'react';
import type { MotionComponentProps, TemplateDefinition } from '../index';
import { AppWindow } from './AppWindow';
import { Avatar } from './Avatar';
import { AvatarStack } from './AvatarStack';
import { Background } from './Background';
import { Camera } from './Camera';
import { Checkbox } from './Checkbox';
import { CodeSnippet } from './CodeSnippet';
import { CropMarks } from './CropMarks';
import { Icon } from './Icon';
import { NotificationStack } from './NotificationStack';
import { Pointer } from './Pointer';
import { PosterArt } from './PosterArt';
import { Scribble } from './Scribble';
import { Shape } from './Shape';
import { SpeakingIndicator } from './SpeakingIndicator';
import { TerminalDemo } from './TerminalDemo';
import { TimelineRoadmap } from './TimelineRoadmap';
import { TypeText } from './TypeText';
import { UiPanel } from './UiPanel';
import { Waveform } from './Waveform';

export { FONT_FAMILIES } from './fonts';

import { Halftone } from './Halftone';
import { ImageCard } from './ImageCard';
import { Pill } from './Pill';

function define(id: string, component: ComponentType<MotionComponentProps>): TemplateDefinition {
  const manifest = TEMPLATE_CATALOG[id];
  if (!manifest) throw new Error(`No template manifest for ${id}`);
  return { ...manifest, component };
}

export const TEMPLATES: Record<string, TemplateDefinition> = Object.freeze({
  background: define('background', Background),
  scribble: define('scribble', Scribble),
  pointer: define('pointer', Pointer),
  checkbox: define('checkbox', Checkbox),
  typeText: define('typeText', TypeText),
  waveform: define('waveform', Waveform),
  camera: define('camera', Camera),
  appWindow: define('appWindow', AppWindow),
  imageCard: define('imageCard', ImageCard),
  halftone: define('halftone', Halftone),
  pill: define('pill', Pill),
  avatar: define('avatar', Avatar),
  avatarStack: define('avatarStack', AvatarStack),
  speakingIndicator: define('speakingIndicator', SpeakingIndicator),
  posterArt: define('posterArt', PosterArt),
  cropMarks: define('cropMarks', CropMarks),
  shape: define('shape', Shape),
  icon: define('icon', Icon),
  uiPanel: define('uiPanel', UiPanel),
  codeSnippet: define('codeSnippet', CodeSnippet),
  terminalDemo: define('terminalDemo', TerminalDemo),
  notificationStack: define('notificationStack', NotificationStack),
  timelineRoadmap: define('timelineRoadmap', TimelineRoadmap),
});
