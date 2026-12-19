import { createProject } from '@motion-studio/core';
import { Composition, registerRoot } from 'remotion';
import {
  TIMELINE_COMPOSITION_ID,
  TimelineComposition,
  type TimelineInputProps,
  timelineMetadata,
} from './index';

const defaults: TimelineInputProps = {
  project: createProject({ name: 'Timeline', preset: '16:9' }),
  assetUrls: {},
};

function Root() {
  return (
    <Composition
      id={TIMELINE_COMPOSITION_ID}
      component={TimelineComposition}
      defaultProps={defaults}
      calculateMetadata={({ props }) => timelineMetadata(props.project)}
    />
  );
}

registerRoot(Root);
