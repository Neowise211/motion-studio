import { type CSSProperties, useMemo } from 'react';
import { interpolate, spring } from 'remotion';
import type { MotionComponentProps as Sample } from '../index';

function progress({ frame }: Sample, start: number, end: number) {
  return interpolate(frame, [start, end], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
}
function entrance({ frame, fps, duration }: Sample, delay = 0) {
  return spring({
    frame: frame - delay,
    fps,
    durationInFrames: Math.max(1, Math.min(fps, Math.floor(duration * 0.55))),
    config: { damping: 19, stiffness: 135 },
  });
}
function layout({ width, height, props }: Sample) {
  const unit = Math.min(width, height);
  const base: CSSProperties = {
    width,
    height,
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    boxSizing: 'border-box',
    fontFamily: 'Arial, sans-serif',
    textAlign: 'center',
    overflowWrap: 'anywhere',
    lineHeight: 1.04,
    color: String(props.color ?? props.accent),
    backgroundColor: props.background ? String(props.background) : undefined,
  };
  return { unit, base };
}

// Limit line lengths on narrow canvases while keeping complete words together where possible.
function lines(text: string, limit: number) {
  const result: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      if (line && line.length + 1 + word.length > limit) {
        result.push(line);
        line = '';
      }
      line += (line ? ' ' : '') + word;
    }
    result.push(line);
  }
  return result;
}

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

export function Title(s: Sample) {
  const { base, unit } = layout(s);
  const { props: p, width, height } = s;
  const left = p.align === 'left';
  const text = String(p.text);
  const rows = lines(text, width > height ? 18 : 11);
  const size = Math.min(
    unit * 0.19,
    (width * 0.84) / Math.max(...rows.map((row) => row.length * 0.54)),
    (height * 0.58) / rows.length,
  );
  const reveal = entrance(s);
  const subtitle = String(p.subtitle);
  const letters = useMemo(() => Array.from(segmenter.segment(text)), [text]);
  return (
    <div
      style={{
        ...base,
        paddingInline: width * 0.075,
        alignItems: left ? 'flex-start' : 'center',
        textAlign: left ? 'left' : 'center',
      }}
    >
      {[-1, 1].map((side) => (
        <div
          key={side}
          style={{
            position: 'absolute',
            width: unit * 1.2,
            height: unit * 1.2,
            borderRadius: '50%',
            border: `${unit * 0.002}px solid currentColor`,
            opacity: 0.18,
            top: side === 1 ? '68%' : undefined,
            bottom: side === -1 ? '68%' : undefined,
            left: side === 1 ? '56%' : undefined,
            right: side === -1 ? '56%' : undefined,
            transform: `scale(${reveal})`,
            boxShadow: `0 0 0 ${unit * 0.045}px ${p.color}30, 0 0 0 ${unit * 0.1}px ${p.color}18`,
          }}
        />
      ))}
      <div
        style={{
          fontWeight: 900,
          fontSize: size,
          letterSpacing: '-.063em',
          whiteSpace: 'pre-wrap',
          textWrap: 'balance',
          maxWidth: '100%',
        }}
      >
        {letters.map(({ segment, index }, i) => {
          const t = entrance(s, Math.round((i / letters.length) * Math.min(s.fps * 0.55, s.duration * 0.32)));
          return (
            <span
              key={index}
              style={{
                position: 'relative',
                opacity: t,
                top: `${(1 - t) * 0.72}em`,
              }}
            >
              {segment}
            </span>
          );
        })}
      </div>
      {subtitle && (
        <div
          style={{
            fontSize: Math.min(unit * 0.043, (width * 3) / subtitle.length),
            letterSpacing: '.08em',
            marginTop: unit * 0.04,
            opacity: progress(s, s.duration * 0.2, s.duration * 0.42),
          }}
        >
          {subtitle}
        </div>
      )}
    </div>
  );
}

export function LowerThird(s: Sample) {
  const { base, unit } = layout(s);
  const p = s.props;
  const t = entrance(s);
  return (
    <div
      style={{
        ...base,
        alignItems: 'flex-start',
        justifyContent: 'flex-end',
        padding: `0 7% ${s.height * 0.12}px`,
        textAlign: 'left',
      }}
    >
      <div
        style={{
          maxWidth: '100%',
          boxSizing: 'border-box',
          background: 'rgba(12,14,22,.92)',
          borderLeft: `${unit * 0.012}px solid ${p.accent}`,
          padding: `${unit * 0.038}px ${unit * 0.052}px`,
          opacity: t,
          transform: `translateX(${(t - 1) * 110}%)`,
        }}
      >
        <div style={{ fontSize: unit * 0.067, fontWeight: 700, letterSpacing: '-.04em' }}>{p.name}</div>
        {p.role && (
          <div
            style={{
              fontSize: unit * 0.032,
              letterSpacing: '.1em',
              marginTop: unit * 0.014,
              textTransform: 'uppercase',
              opacity: entrance(s, s.duration * 0.08),
            }}
          >
            {p.role}
          </div>
        )}
      </div>
    </div>
  );
}

export function Counter(s: Sample) {
  const { base, unit } = layout(s);
  const p = s.props;
  const t = progress(s, 0, Math.max(1, (s.duration - 1) * 0.7));
  const from = Number(p.from),
    to = Number(p.to);
  const number = interpolate(t, [0, 1], [from, to]);
  const format = (n: number) =>
    String(p.prefix) +
    n.toLocaleString('en-US', {
      maximumFractionDigits: Number.isInteger(from) && Number.isInteger(to) ? 0 : 2,
    }) +
    p.suffix;
  const longest = Math.max(format(from).length, format(to).length);
  return (
    <div style={base}>
      <svg
        width={unit * 0.89}
        height={unit * 0.89}
        viewBox="0 0 500 500"
        aria-hidden="true"
        style={{ position: 'absolute' }}
      >
        {Array.from({ length: 100 }, (_, i) => i * 3.6).map((angle) => (
          <path
            key={angle}
            d={angle % 18 === 0 ? 'M250 10v28' : 'M250 10v13'}
            transform={`rotate(${angle} 250 250)`}
            stroke="currentColor"
            strokeWidth="3"
            opacity={angle < t * 360 ? 1 : 0.18}
          />
        ))}
      </svg>
      <div
        style={{
          fontVariantNumeric: 'tabular-nums',
          fontSize: unit * Math.min(0.24, 1.02 / longest),
          fontWeight: 800,
          letterSpacing: '-.065em',
        }}
      >
        {format(number)}
      </div>
      <div
        style={{
          maxWidth: unit * 0.58,
          fontSize: unit * 0.036,
          textTransform: 'uppercase',
          letterSpacing: '.18em',
          marginTop: unit * 0.02,
        }}
      >
        {p.label}
      </div>
    </div>
  );
}

export function Quote(s: Sample) {
  const { base, unit } = layout(s);
  const p = s.props;
  const rows = lines(String(p.quote), s.width > s.height ? 25 : 16);
  const size = Math.min(
    unit * 0.112,
    (s.height * 0.57) / rows.length,
    (s.width * 0.78) / Math.max(...rows.map((row) => row.length * 0.48)),
  );
  let offset = 0;
  return (
    <div style={{ ...base, paddingInline: '10%', alignItems: 'flex-start', textAlign: 'left' }}>
      <div
        style={{ fontFamily: 'Georgia, serif', fontSize: unit * 0.25, lineHeight: 0.6, opacity: entrance(s) }}
      >
        “
      </div>
      {rows.map((row, i) => {
        offset += row.length + 1;
        const delay = (i / rows.length) * s.duration * 0.35;
        return (
          <div
            key={offset}
            style={{
              fontFamily: 'Georgia, serif',
              fontStyle: 'italic',
              fontSize: size,
              minHeight: '1em',
              letterSpacing: '-.035em',
              opacity: progress(s, delay, delay + s.duration * 0.18),
            }}
          >
            {row}
          </div>
        );
      })}
      {p.author && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: unit * 0.028,
            marginTop: unit * 0.065,
            fontSize: unit * 0.031,
            letterSpacing: '.1em',
            textTransform: 'uppercase',
            opacity: progress(s, s.duration * 0.31, s.duration * 0.5),
          }}
        >
          <span style={{ width: unit * 0.105, height: unit * 0.003, background: 'currentColor' }} />
          {p.author}
        </div>
      )}
    </div>
  );
}

export function EndCard(s: Sample) {
  const { base, unit } = layout(s);
  const p = s.props;
  const t = entrance(s);
  const cta = entrance(s, s.duration * 0.15);
  return (
    <div style={{ ...base, paddingInline: '9%' }}>
      <svg
        width={unit * 0.17}
        height={unit * 0.17}
        viewBox="-50 -50 100 100"
        aria-hidden="true"
        style={{ transform: `rotate(${t * 90}deg) scale(${t})` }}
      >
        {Array.from({ length: 12 }, (_, i) => i * 30).map((angle) => (
          <path
            key={angle}
            transform={`rotate(${angle})`}
            d="M0 12V49"
            stroke="currentColor"
            strokeWidth="8"
          />
        ))}
      </svg>
      <div
        style={{
          fontSize: unit * Math.min(0.13, 1.9 / Math.sqrt(String(p.headline).length * 10)),
          fontWeight: 800,
          letterSpacing: '-.055em',
          textWrap: 'balance',
          marginBlock: unit * 0.055,
          opacity: t,
        }}
      >
        {p.headline}
      </div>
      {p.cta && (
        <div
          style={{
            fontSize: unit * 0.044,
            fontWeight: 700,
            padding: '.52em 1.25em',
            borderRadius: '2em',
            color: String(p.background),
            backgroundColor: String(p.accent),
            transform: `scale(${cta})`,
          }}
        >
          {p.cta}
        </div>
      )}
      <div style={{ marginTop: unit * 0.032, fontSize: unit * 0.032, letterSpacing: '.04em', opacity: cta }}>
        {p.url}
      </div>
    </div>
  );
}
