// The extensible template library: trusted React templates beyond the five locked built-ins (ADR-013).
// One manifest file per template in this folder; the React component lives in packages/motion/src/templates/
// under the same id. Add a template by adding both files and one line to each index. Owner: lane F (templates).
import { appWindow } from './appWindow';
import { avatar } from './avatar';
import { avatarStack } from './avatarStack';
import { background } from './background';
import { camera } from './camera';
import { checkbox } from './checkbox';
import { circularAudioRing } from './circularAudioRing';
import { cropMarks } from './cropMarks';
import { halftone } from './halftone';
import { icon } from './icon';
import { imageCard } from './imageCard';
import { lyricScroll } from './lyricScroll';
import { pill } from './pill';
import { podcastPlayer } from './podcastPlayer';
import { pointer } from './pointer';
import { posterArt } from './posterArt';
import { scribble } from './scribble';
import { shape } from './shape';
import { speakingIndicator } from './speakingIndicator';
import { spectrumBars } from './spectrumBars';
import type { TemplateManifest } from './types';
import { typeText } from './typeText';
import { uiPanel } from './uiPanel';
import { waveform } from './waveform';

export { fillTemplateProps } from './compat';
export type { TemplateExample, TemplateManifest } from './types';

export const TEMPLATE_CATALOG: Record<string, TemplateManifest> = Object.freeze({
  background,
  scribble,
  pointer,
  checkbox,
  typeText,
  waveform,
  camera,
  appWindow,
  imageCard,
  halftone,
  pill,
  avatar,
  avatarStack,
  speakingIndicator,
  posterArt,
  cropMarks,
  shape,
  icon,
  uiPanel,
  spectrumBars,
  circularAudioRing,
  lyricScroll,
  podcastPlayer,
});
