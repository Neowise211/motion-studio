import { describe, expect, it } from 'vitest';
import type { FrameMetrics } from './metrics';
import { evaluateCritique } from './rubric';

function baseFrame(overrides: Partial<FrameMetrics> & { frame: number }): FrameMetrics {
  return {
    width: 320,
    height: 180,
    meanLuminance: 0.35,
    contrastStd: 0.24,
    dominantColors: [
      { hex: '#101828', ratio: 0.55 },
      { hex: '#f8fafc', ratio: 0.3 },
      { hex: '#38bdf8', ratio: 0.15 },
    ],
    edgeDensity: 0.08,
    activeBox: {
      minX: 0.12,
      minY: 0.14,
      maxX: 0.88,
      maxY: 0.86,
      widthFraction: 0.76,
      heightFraction: 0.72,
      areaFraction: 0.55,
      activePixelRatio: 0.42,
      centerX: 0.5,
      centerY: 0.5,
    },
    edgeClipRatio: 0,
    blank: false,
    ...overrides,
  };
}

describe('critique rubric', () => {
  it('scores a healthy animated 16:9 sequence as readyToShip', () => {
    const frames = [
      baseFrame({ frame: 0 }),
      baseFrame({ frame: 30, motionDeltaFromPrev: 0.06 }),
      baseFrame({ frame: 60, motionDeltaFromPrev: 0.05 }),
      baseFrame({ frame: 90, motionDeltaFromPrev: 0.04 }),
    ];
    const result = evaluateCritique(frames, '16:9');
    expect(result.readyToShip).toBe(true);
    expect(result.scores.overall).toBeGreaterThanOrEqual(80);
    expect(result.issues.filter((i) => i.severity === 'critical')).toHaveLength(0);
    expect(result.issues.filter((i) => i.severity === 'major')).toHaveLength(0);
    expect(result.polishChecklist.noBlankFrames).toBe(true);
    expect(result.polishChecklist.subjectScaleHealthy).toBe(true);
    expect(result.polishChecklist.titleSafeClear).toBe(true);
    expect(result.polishChecklist.motionPresent).toBe(true);
  });

  it('flags blank frames with critical layout issues and blocks shipping', () => {
    const frames = [
      baseFrame({ frame: 0 }),
      baseFrame({
        frame: 30,
        blank: true,
        meanLuminance: 0,
        contrastStd: 0,
        edgeDensity: 0,
        activeBox: {
          minX: 0,
          minY: 0,
          maxX: 0,
          maxY: 0,
          widthFraction: 0,
          heightFraction: 0,
          areaFraction: 0,
          activePixelRatio: 0,
          centerX: 0.5,
          centerY: 0.5,
        },
        motionDeltaFromPrev: 0.25,
      }),
      baseFrame({ frame: 60, motionDeltaFromPrev: 0.25 }),
    ];
    const result = evaluateCritique(frames, '16:9');
    expect(result.readyToShip).toBe(false);
    expect(result.polishChecklist.noBlankFrames).toBe(false);
    expect(result.polishChecklist.timingBalanced).toBe(false);
    expect(result.issues.some((i) => i.severity === 'critical' && i.dimension === 'layout')).toBe(true);
    expect(result.issues.some((i) => i.dimension === 'timing')).toBe(true);
    expect(result.worstFrames[0]?.frame).toBe(30);
  });

  it('flags tiny centered content on 16:9 as critical scale issue', () => {
    const tiny = baseFrame({
      frame: 15,
      activeBox: {
        minX: 0.35,
        minY: 0.35,
        maxX: 0.65,
        maxY: 0.65,
        widthFraction: 0.3,
        heightFraction: 0.3,
        areaFraction: 0.09,
        activePixelRatio: 0.07,
        centerX: 0.5,
        centerY: 0.5,
      },
      motionDeltaFromPrev: 0.03,
    });
    const result = evaluateCritique([baseFrame({ frame: 0 }), tiny], '16:9');
    expect(result.readyToShip).toBe(false);
    expect(result.polishChecklist.subjectScaleHealthy).toBe(false);
    const scaleIssue = result.issues.find((i) => i.dimension === 'scale' && i.severity === 'critical');
    expect(scaleIssue).toBeDefined();
    expect(scaleIssue?.frame).toBe(15);
    expect(scaleIssue?.suggestion).toMatch(/90-110px|1\.25-1\.6x/);
  });

  it('flags clipped frame edges as major layout issue', () => {
    const frames = [
      baseFrame({ frame: 0, edgeClipRatio: 0.14 }),
      baseFrame({ frame: 30, motionDeltaFromPrev: 0.05 }),
    ];
    const result = evaluateCritique(frames, '16:9');
    expect(result.readyToShip).toBe(false);
    expect(result.polishChecklist.titleSafeClear).toBe(false);
    const issue = result.issues.find((i) => i.dimension === 'layout' && i.severity === 'major');
    expect(issue?.message).toContain('frame edge');
    expect(issue?.suggestion).toContain('title-safe');
  });

  it('flags mismatched reference palette and names expected vs actual hex colors', () => {
    const frames = [
      baseFrame({
        frame: 0,
        dominantColors: [
          { hex: '#f5f5f5', ratio: 0.7 },
          { hex: '#00aaee', ratio: 0.3 },
        ],
        reference: {
          visualSimilarity: 0.3,
          luminanceMae: 0.65,
          correlation: 0.25,
          paletteSimilarity: 0.28,
          dominantColors: [
            { hex: '#102030', ratio: 0.7 },
            { hex: '#ff6600', ratio: 0.3 },
          ],
        },
      }),
    ];
    const result = evaluateCritique(frames, '16:9');
    expect(result.readyToShip).toBe(false);
    expect(result.polishChecklist.paletteMatched).toBe(false);
    const issue = result.issues.find((i) => i.dimension === 'colour' && i.severity === 'major');
    expect(issue?.message).toContain('#102030');
    expect(issue?.message).toContain('#f5f5f5');
    expect(result.scores.colour).toBeLessThan(35);
  });

  it('scores identical reference comparison highly', () => {
    const frames = [
      baseFrame({
        frame: 0,
        reference: {
          visualSimilarity: 1,
          luminanceMae: 0,
          correlation: 1,
          paletteSimilarity: 1,
          dominantColors: [
            { hex: '#101828', ratio: 0.55 },
            { hex: '#f8fafc', ratio: 0.3 },
            { hex: '#38bdf8', ratio: 0.15 },
          ],
        },
      }),
      baseFrame({
        frame: 30,
        motionDeltaFromPrev: 0.05,
        reference: {
          visualSimilarity: 1,
          luminanceMae: 0,
          correlation: 1,
          paletteSimilarity: 1,
          dominantColors: [
            { hex: '#101828', ratio: 0.55 },
            { hex: '#f8fafc', ratio: 0.3 },
            { hex: '#38bdf8', ratio: 0.15 },
          ],
        },
      }),
    ];
    const result = evaluateCritique(frames, '16:9');
    expect(result.scores.colour).toBe(100);
    expect(result.scores.layout).toBe(100);
    expect(result.polishChecklist.paletteMatched).toBe(true);
  });

  it('flags static stretches of 3+ consecutive frames as minor motion issue', () => {
    const frames = [
      baseFrame({ frame: 0 }),
      baseFrame({ frame: 15, motionDeltaFromPrev: 0.001 }),
      baseFrame({ frame: 30, motionDeltaFromPrev: 0.002 }),
      baseFrame({ frame: 45, motionDeltaFromPrev: 0.001 }),
    ];
    const result = evaluateCritique(frames, '16:9');
    expect(result.polishChecklist.motionPresent).toBe(false);
    expect(result.issues.some((i) => i.dimension === 'motion' && i.severity === 'minor')).toBe(true);
    expect(result.scores.motion).toBeLessThan(35);
  });
});
