import { describe, expect, it } from 'vitest';
import { humanizeName } from './humanize';

describe('humanizeName', () => {
  it('splits camelCase into a sentence', () => {
    expect(humanizeName('charsPerSecond')).toBe('Chars per second');
    expect(humanizeName('highlightUntil')).toBe('Highlight until');
    expect(humanizeName('barWidth')).toBe('Bar width');
    expect(humanizeName('text')).toBe('Text');
  });
  it('keeps known acronyms upper case', () => {
    expect(humanizeName('originX')).toBe('Origin X');
    expect(humanizeName('imageURL')).toBe('Image URL');
    expect(humanizeName('url')).toBe('URL');
    expect(humanizeName('assetId')).toBe('Asset ID');
    expect(humanizeName('tintRgb')).toBe('Tint RGB');
  });
  it('handles digits, separators and empty input', () => {
    expect(humanizeName('color2')).toBe('Color2');
    expect(humanizeName('highlight_color')).toBe('Highlight color');
    expect(humanizeName('')).toBe('');
  });
});
