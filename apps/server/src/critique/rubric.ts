// Structured visual polish rubric and actionable fix recommendations.
// Consumes FrameMetrics[] and outputs dimension scores (0..100), ranked issues, checklist, and ship gate.

import type { Preset } from '@motion-studio/core';
import type { FrameMetrics } from './metrics';

export type CritiqueDimension =
  'scale' | 'layout' | 'typography' | 'colour' | 'motion' | 'timing' | 'contrast';

export type IssueSeverity = 'critical' | 'major' | 'minor';

export type CritiqueIssue = {
  severity: IssueSeverity;
  dimension: CritiqueDimension;
  /** Timeline frame index, or null for sequence-level issues. */
  frame: number | null;
  message: string;
  suggestion: string;
};

export type DimensionScores = Record<CritiqueDimension, number> & {
  overall: number;
};

export type PolishChecklist = {
  noBlankFrames: boolean;
  subjectScaleHealthy: boolean;
  titleSafeClear: boolean;
  contrastReadable: boolean;
  motionPresent: boolean;
  paletteMatched: boolean;
  timingBalanced: boolean;
};

export type WorstFrame = {
  frame: number;
  score: number;
  issues: number;
  reason: string;
};

export type CritiqueEvaluation = {
  scores: DimensionScores;
  issues: CritiqueIssue[];
  polishChecklist: PolishChecklist;
  worstFrames: WorstFrame[];
  readyToShip: boolean;
};

const SEVERITY_RANK: Record<IssueSeverity, number> = {
  critical: 0,
  major: 1,
  minor: 2,
};

const STATIC_DELTA_THRESHOLD = 0.005;
const STATIC_RUN_LENGTH = 3;
const EDGE_CLIP_MAJOR = 0.08;
const REF_SCALE_MIN_RATIO = 0.55;
const REF_SCALE_MAX_RATIO = 1.8;
const REF_SCALE_ABS_FLOOR = 0.015;
const REF_CLIP_TOLERANCE = 0.12;
const PALETTE_SIM_MAJOR = 0.55;
const VISUAL_SIM_MAJOR = 0.45;
const LOW_CONTRAST_MAJOR = 0.06;
const HIGH_CONTRAST_TARGET = 0.16;

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function scaleThresholds(preset: Preset): { critical: number; target: number } {
  if (preset === '16:9') return { critical: 0.18, target: 0.42 };
  if (preset === '9:16') return { critical: 0.16, target: 0.38 };
  return { critical: 0.16, target: 0.4 };
}

function topHexList(colors: readonly { hex: string }[], limit = 3): string {
  return colors
    .slice(0, limit)
    .map((c) => c.hex)
    .join(', ');
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

type ScaleAssessment = {
  kind: 'ok' | 'tiny' | 'oversized';
  mode: 'reference' | 'standalone';
  fidelity: number;
  ratio?: number;
  refArea?: number;
};

function assessScale(frame: FrameMetrics, preset: Preset): ScaleAssessment {
  const { critical, target } = scaleThresholds(preset);
  const remakeArea = frame.activeBox.areaFraction;
  const refMetrics = frame.reference?.referenceMetrics;

  if (refMetrics) {
    const refArea = refMetrics.areaRatio;
    if (refArea < REF_SCALE_ABS_FLOOR) {
      return { kind: 'ok', mode: 'reference', fidelity: 1, refArea };
    }
    const ratio = remakeArea / refArea;
    if (remakeArea < REF_SCALE_ABS_FLOOR || ratio < REF_SCALE_MIN_RATIO) {
      return {
        kind: 'tiny',
        mode: 'reference',
        fidelity: Math.max(0, Math.min(1, ratio)),
        ratio,
        refArea,
      };
    }
    if (ratio > REF_SCALE_MAX_RATIO) {
      return {
        kind: 'oversized',
        mode: 'reference',
        fidelity: Math.max(0, Math.min(1, refArea / remakeArea)),
        ratio,
        refArea,
      };
    }
    return {
      kind: 'ok',
      mode: 'reference',
      fidelity: Math.max(0, Math.min(1, 1 - Math.abs(ratio - 1) * 0.25)),
      ratio,
      refArea,
    };
  }

  const standaloneFidelity = target > 0 ? Math.min(1, remakeArea / target) : 0;
  return {
    kind: remakeArea < critical ? 'tiny' : 'ok',
    mode: 'standalone',
    fidelity: standaloneFidelity,
  };
}

function isEdgeClipped(frame: FrameMetrics): boolean {
  const refMetrics = frame.reference?.referenceMetrics;
  if (refMetrics) {
    return frame.edgeClipRatio > refMetrics.edgeClipRatio + REF_CLIP_TOLERANCE;
  }
  return frame.edgeClipRatio > EDGE_CLIP_MAJOR;
}

function scoreFrameHeuristic(
  frame: FrameMetrics,
  preset: Preset,
  frameIssueCount: number,
  hasCritical: boolean,
): { score: number; reason: string } {
  const { target } = scaleThresholds(preset);
  let score = 100;
  const reasons: string[] = [];

  if (frame.blank) {
    return { score: 0, reason: 'Blank or near-empty frame' };
  }
  const scale = assessScale(frame, preset);
  if (scale.mode === 'reference') {
    if (scale.kind === 'tiny') {
      score -= 40;
      reasons.push(`tiny content (${pct(frame.activeBox.areaFraction)} vs ${pct(scale.refArea ?? 0)} ref)`);
    } else if (scale.kind === 'oversized') {
      score -= 25;
      reasons.push(
        `oversized content (${pct(frame.activeBox.areaFraction)} vs ${pct(scale.refArea ?? 0)} ref)`,
      );
    }
  } else if (scale.kind === 'tiny') {
    score -= 40;
    reasons.push(`tiny content (${pct(frame.activeBox.areaFraction)})`);
  } else if (frame.activeBox.areaFraction < target) {
    score -= Math.round(((target - frame.activeBox.areaFraction) / target) * 20);
  }
  if (isEdgeClipped(frame)) {
    score -= 28;
    const refMetrics = frame.reference?.referenceMetrics;
    if (refMetrics) {
      reasons.push(`edge clipping (${pct(frame.edgeClipRatio)} vs ${pct(refMetrics.edgeClipRatio)} ref)`);
    } else {
      reasons.push(`edge clipping (${pct(frame.edgeClipRatio)})`);
    }
  }
  if (frame.contrastStd < LOW_CONTRAST_MAJOR) {
    score -= 26;
    reasons.push(`low contrast (${frame.contrastStd.toFixed(2)})`);
  }
  if (frame.edgeDensity < 0.012) {
    score -= 18;
    reasons.push('sparse detail');
  } else if (frame.edgeDensity > 0.35) {
    score -= 10;
    reasons.push('visually crowded');
  }
  if (frame.reference) {
    if (frame.reference.paletteSimilarity < PALETTE_SIM_MAJOR) {
      score -= 22;
      reasons.push(`palette mismatch (${frame.reference.paletteSimilarity.toFixed(2)})`);
    }
    if (frame.reference.visualSimilarity < VISUAL_SIM_MAJOR) {
      score -= 18;
      reasons.push(`low ref match (${frame.reference.visualSimilarity.toFixed(2)})`);
    }
  }
  if (hasCritical) score = Math.min(score, 40);
  if (reasons.length === 0 && frameIssueCount > 0) {
    reasons.push(`${frameIssueCount} issue${frameIssueCount === 1 ? '' : 's'}`);
  }
  return {
    score: clampScore(score),
    reason: reasons.length > 0 ? reasons.join(', ') : 'Healthy frame',
  };
}

/** Evaluate a sequence of analyzed frames against the visual polish rubric. */
export function evaluateCritique(frames: readonly FrameMetrics[], preset: Preset): CritiqueEvaluation {
  if (frames.length === 0) {
    return {
      scores: {
        scale: 0,
        layout: 0,
        typography: 0,
        colour: 0,
        motion: 0,
        timing: 0,
        contrast: 0,
        overall: 0,
      },
      issues: [
        {
          severity: 'critical',
          dimension: 'layout',
          frame: null,
          message: 'No frames were sampled for critique.',
          suggestion: 'Verify the project duration and frame selection range.',
        },
      ],
      polishChecklist: {
        noBlankFrames: false,
        subjectScaleHealthy: false,
        titleSafeClear: false,
        contrastReadable: false,
        motionPresent: false,
        paletteMatched: true,
        timingBalanced: false,
      },
      worstFrames: [],
      readyToShip: false,
    };
  }

  const issues: CritiqueIssue[] = [];
  const { critical: minScaleArea, target: targetScaleArea } = scaleThresholds(preset);
  const blankFrames = frames.filter((f) => f.blank);
  const nonBlank = frames.filter((f) => !f.blank);
  const hasRef = frames.some((f) => f.reference !== undefined);
  const hasRefMetrics = frames.some((f) => f.reference?.referenceMetrics !== undefined);

  // Per-frame checks
  let hasEdgeClipIssue = false;
  for (const frame of frames) {
    if (frame.blank) {
      issues.push({
        severity: 'critical',
        dimension: 'layout',
        frame: frame.frame,
        message: `Frame ${frame.frame} is blank or near-empty.`,
        suggestion: 'Ensure a visible background and active clip cover this timestamp.',
      });
      continue;
    }

    const scale = assessScale(frame, preset);
    if (scale.mode === 'reference') {
      if (scale.kind === 'tiny') {
        issues.push({
          severity: 'critical',
          dimension: 'scale',
          frame: frame.frame,
          message: `Content occupies only ${pct(frame.activeBox.areaFraction)} of frame ${frame.frame} vs ${pct(scale.refArea ?? 0)} in reference (${(scale.ratio ?? 0).toFixed(2)}x).`,
          suggestion: 'Scale foreground elements up to match the reference framing and occupancy.',
        });
      } else if (scale.kind === 'oversized') {
        issues.push({
          severity: 'major',
          dimension: 'scale',
          frame: frame.frame,
          message: `Content occupies ${pct(frame.activeBox.areaFraction)} of frame ${frame.frame} vs ${pct(scale.refArea ?? 0)} in reference (${(scale.ratio ?? 0).toFixed(2)}x — oversized).`,
          suggestion: 'Scale foreground elements down or add breathing room to match the reference framing.',
        });
      }
    } else if (scale.kind === 'tiny') {
      issues.push({
        severity: 'critical',
        dimension: 'scale',
        frame: frame.frame,
        message: `Content occupies only ${pct(frame.activeBox.areaFraction)} of frame ${frame.frame}.`,
        suggestion: 'Increase headline size to 90-110px or panel scale to 1.25-1.6x.',
      });
    }

    if (isEdgeClipped(frame)) {
      hasEdgeClipIssue = true;
      const refMetrics = frame.reference?.referenceMetrics;
      if (refMetrics) {
        issues.push({
          severity: 'major',
          dimension: 'layout',
          frame: frame.frame,
          message: `Elements touch the frame edge on frame ${frame.frame} (${pct(frame.edgeClipRatio)} of border vs ${pct(refMetrics.edgeClipRatio)} in reference).`,
          suggestion: 'Pull unintended edge-touching elements inside the frame to match reference margins.',
        });
      } else {
        issues.push({
          severity: 'major',
          dimension: 'layout',
          frame: frame.frame,
          message: `Elements touch the frame edge on frame ${frame.frame} (${pct(frame.edgeClipRatio)} of border).`,
          suggestion: 'Pull elements inside the 80% title-safe area or reduce scale.',
        });
      }
    }

    if (frame.contrastStd < LOW_CONTRAST_MAJOR) {
      issues.push({
        severity: 'major',
        dimension: 'contrast',
        frame: frame.frame,
        message: `Frame ${frame.frame} has very low contrast (std ${frame.contrastStd.toFixed(3)}).`,
        suggestion: 'Deepen the background or brighten foreground text/graphics for crisp separation.',
      });
    } else if (frame.meanLuminance > 0.9 && frame.contrastStd < 0.09) {
      issues.push({
        severity: 'minor',
        dimension: 'contrast',
        frame: frame.frame,
        message: `Frame ${frame.frame} appears washed out (luminance ${frame.meanLuminance.toFixed(2)}).`,
        suggestion: 'Lower highlight brightness or introduce darker anchor shapes and copy.',
      });
    }

    if (frame.edgeDensity < 0.01) {
      issues.push({
        severity: 'minor',
        dimension: 'typography',
        frame: frame.frame,
        message: `Frame ${frame.frame} has very sparse visual detail (edge density ${frame.edgeDensity.toFixed(3)}).`,
        suggestion: 'Add stronger typography weight, supporting iconography, or structured framing.',
      });
    } else if (frame.edgeDensity > 0.35) {
      issues.push({
        severity: 'minor',
        dimension: 'typography',
        frame: frame.frame,
        message: `Frame ${frame.frame} looks visually dense (edge density ${frame.edgeDensity.toFixed(3)}).`,
        suggestion: 'Cut secondary copy, increase padding, or split content across two beats.',
      });
    }

    if (frame.reference) {
      if (frame.reference.paletteSimilarity < PALETTE_SIM_MAJOR) {
        issues.push({
          severity: 'major',
          dimension: 'colour',
          frame: frame.frame,
          message: `Palette diverges from reference on frame ${frame.frame} (similarity ${frame.reference.paletteSimilarity.toFixed(2)}). Expected ${topHexList(frame.reference.dominantColors)}; got ${topHexList(frame.dominantColors)}.`,
          suggestion: 'Align background and accent tokens to match the reference dominant palette.',
        });
      }
      if (frame.reference.visualSimilarity < VISUAL_SIM_MAJOR) {
        issues.push({
          severity: 'major',
          dimension: 'layout',
          frame: frame.frame,
          message: `Frame ${frame.frame} deviates structurally from reference (similarity ${frame.reference.visualSimilarity.toFixed(2)}).`,
          suggestion: 'Compare the side-by-side contact sheet and rebalance composition weight and contrast.',
        });
      }
    }
  }

  // Motion & static-stretch detection across consecutive sampled frames
  const deltas = frames
    .slice(1)
    .map((f) => f.motionDeltaFromPrev ?? 0)
    .filter((d) => Number.isFinite(d));

  let staticRun = 1;
  let longestStaticRun = 1;
  let staticStretches = 0;
  for (let i = 1; i < frames.length; i++) {
    const delta = frames[i]?.motionDeltaFromPrev ?? 0;
    if (delta < STATIC_DELTA_THRESHOLD) {
      staticRun++;
      if (staticRun > longestStaticRun) longestStaticRun = staticRun;
      if (staticRun === STATIC_RUN_LENGTH) {
        staticStretches++;
        issues.push({
          severity: 'minor',
          dimension: 'motion',
          frame: frames[i]?.frame ?? null,
          message: `Static stretch detected ending at frame ${frames[i]?.frame} (>= ${STATIC_RUN_LENGTH} consecutive frames with motion delta < ${STATIC_DELTA_THRESHOLD}).`,
          suggestion: 'Add spring entrance, subtle camera drift, or kinetic text motion.',
        });
      }
    } else {
      staticRun = 1;
    }
  }

  // Timing check: mid-timeline blank gaps or overly abrupt cut cadence
  const midBlanks = blankFrames.filter(
    (f) => f.frame !== frames[0]?.frame && f.frame !== frames[frames.length - 1]?.frame,
  );
  if (midBlanks.length > 0) {
    issues.push({
      severity: 'major',
      dimension: 'timing',
      frame: midBlanks[0]?.frame ?? null,
      message: `${midBlanks.length} blank gap${midBlanks.length === 1 ? '' : 's'} detected mid-timeline.`,
      suggestion: 'Close timeline gaps or extend adjacent clip transitions so pacing stays continuous.',
    });
  }

  // Dimension scoring
  const medianArea = median(frames.map((f) => f.activeBox.areaFraction));
  const criticalScaleCount = issues.filter(
    (i) => i.dimension === 'scale' && i.severity === 'critical',
  ).length;
  const majorScaleCount = issues.filter((i) => i.dimension === 'scale' && i.severity === 'major').length;
  let scaleScore: number;
  if (hasRefMetrics) {
    const medianFidelity = median(frames.map((f) => (f.blank ? 0 : assessScale(f, preset).fidelity)));
    scaleScore = clampScore(
      medianFidelity * 100 - criticalScaleCount * 10 - majorScaleCount * 6 - blankFrames.length * 10,
    );
  } else {
    const scaleRatio = targetScaleArea > 0 ? Math.min(1, medianArea / targetScaleArea) : 0;
    scaleScore = clampScore(
      scaleRatio * 95 + (nonBlank.length > 0 ? 5 : 0) - criticalScaleCount * 10 - blankFrames.length * 10,
    );
  }

  const clipPenalty = frames.filter((f) => !f.blank && isEdgeClipped(f)).length * 18;
  const blankPenalty = (blankFrames.length / frames.length) * 80;
  const refLayoutBonus = hasRef
    ? (() => {
        const sims = frames
          .map((f) => f.reference?.visualSimilarity)
          .filter((v): v is number => v !== undefined);
        return sims.length > 0 ? median(sims) : 1;
      })()
    : 1;
  const layoutScore = clampScore((hasRef ? 60 + refLayoutBonus * 40 : 100) - clipPenalty - blankPenalty);

  const medianEdges = median(nonBlank.map((f) => f.edgeDensity));
  let typographyScore = 0;
  if (nonBlank.length > 0) {
    if (medianEdges < 0.01) typographyScore = clampScore((medianEdges / 0.01) * 50);
    else if (medianEdges <= 0.04) typographyScore = clampScore(55 + ((medianEdges - 0.01) / 0.03) * 35);
    else if (medianEdges <= 0.25) typographyScore = clampScore(90 + Math.min(10, (medianEdges - 0.04) * 50));
    else typographyScore = clampScore(Math.max(45, 95 - (medianEdges - 0.25) * 180));
    // Tiny active height usually means unreadable body/headline copy.
    const medianH = median(nonBlank.map((f) => f.activeBox.heightFraction));
    if (medianH < 0.15) typographyScore = clampScore(typographyScore - 20);
  }

  const medianContrast = median(frames.map((f) => f.contrastStd));
  const contrastPenalty =
    issues.filter((i) => i.dimension === 'contrast' && i.severity === 'major').length * 12;
  const contrastScore = clampScore(
    Math.min(1, medianContrast / HIGH_CONTRAST_TARGET) * 100 - contrastPenalty,
  );

  let colourScore: number;
  let meanPaletteSim = 1;
  if (hasRef) {
    const sims = frames
      .map((f) => f.reference?.paletteSimilarity)
      .filter((v): v is number => v !== undefined);
    meanPaletteSim = sims.length > 0 ? sims.reduce((a, b) => a + b, 0) / sims.length : 1;
    colourScore = clampScore(meanPaletteSim * 100);
  } else {
    // Without reference, reward intentional multi-tone palettes over monochrome wash.
    const avgSwatches =
      nonBlank.length > 0
        ? nonBlank.reduce((acc, f) => acc + f.dominantColors.filter((c) => c.ratio >= 0.03).length, 0) /
          nonBlank.length
        : 0;
    const base = nonBlank.length === 0 ? 0 : Math.min(100, 45 + avgSwatches * 16);
    colourScore = clampScore(base - (medianContrast < LOW_CONTRAST_MAJOR ? 20 : 0));
  }

  let motionScore: number;
  if (deltas.length === 0) {
    motionScore = nonBlank.length > 0 ? 50 : 0;
  } else {
    const avgDelta = deltas.reduce((a, b) => a + b, 0) / deltas.length;
    const activeTransitions = deltas.filter((d) => d >= STATIC_DELTA_THRESHOLD).length / deltas.length;
    motionScore = clampScore(
      nonBlank.length === 0
        ? 0
        : activeTransitions * 75 + Math.min(1, avgDelta / 0.04) * 25 - staticStretches * 18,
    );
  }

  const harshCuts = deltas.filter((d) => d > 0.35).length;
  const harshRatio = deltas.length > 0 ? harshCuts / deltas.length : 0;
  const staticPenalty = longestStaticRun >= STATIC_RUN_LENGTH ? Math.min(35, (longestStaticRun - 1) * 10) : 0;
  const timingScore = clampScore(
    (nonBlank.length === 0 ? 0 : 95) -
      blankPenalty -
      midBlanks.length * 15 -
      staticPenalty -
      (harshRatio > 0.6 ? 20 : 0),
  );

  const overall = clampScore(
    scaleScore * 0.22 +
      layoutScore * 0.18 +
      typographyScore * 0.14 +
      colourScore * 0.14 +
      motionScore * 0.12 +
      timingScore * 0.1 +
      contrastScore * 0.1,
  );

  // Rank issues: severity first, then dimension, then frame
  issues.sort((a, b) => {
    const sev = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (sev !== 0) return sev;
    const dim = a.dimension.localeCompare(b.dimension);
    if (dim !== 0) return dim;
    return (a.frame ?? -1) - (b.frame ?? -1);
  });

  // Identify worst frames
  const worstFrames: WorstFrame[] = frames
    .map((f) => {
      const fIssues = issues.filter((i) => i.frame === f.frame);
      const hasCritical = fIssues.some((i) => i.severity === 'critical');
      const { score, reason } = scoreFrameHeuristic(f, preset, fIssues.length, hasCritical);
      return { frame: f.frame, score, issues: fIssues.length, reason };
    })
    .sort((a, b) => a.score - b.score || b.issues - a.issues || a.frame - b.frame)
    .slice(0, 3);

  const polishChecklist: PolishChecklist = {
    noBlankFrames: blankFrames.length === 0,
    subjectScaleHealthy: hasRefMetrics
      ? nonBlank.length > 0 && criticalScaleCount === 0 && majorScaleCount === 0
      : medianArea >= minScaleArea && criticalScaleCount === 0,
    titleSafeClear: !hasEdgeClipIssue,
    contrastReadable: nonBlank.length > 0 && medianContrast >= LOW_CONTRAST_MAJOR * 1.5,
    motionPresent: frames.length < STATIC_RUN_LENGTH || longestStaticRun < STATIC_RUN_LENGTH,
    paletteMatched: !hasRef || meanPaletteSim >= PALETTE_SIM_MAJOR,
    timingBalanced: midBlanks.length === 0 && longestStaticRun < STATIC_RUN_LENGTH,
  };

  const hasCritical = issues.some((i) => i.severity === 'critical');
  const hasMajor = issues.some((i) => i.severity === 'major');
  const readyToShip = overall >= 75 && !hasCritical && !hasMajor;

  return {
    scores: {
      scale: scaleScore,
      layout: layoutScore,
      typography: typographyScore,
      colour: colourScore,
      motion: motionScore,
      timing: timingScore,
      contrast: contrastScore,
      overall,
    },
    issues,
    polishChecklist,
    worstFrames,
    readyToShip,
  };
}
