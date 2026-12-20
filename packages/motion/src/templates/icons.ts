// Built-in interface icons, drawn as SVG paths in a 24x24 box. No icon font, no external files.
// Elements are stroked by default; `dot` elements are always filled; `solid` elements are also filled when the
// icon is drawn `filled`.

export type IconElement = { d: string; dot?: boolean; solid?: boolean };

const circle = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy} A${r} ${r} 0 1 0 ${cx + r} ${cy} A${r} ${r} 0 1 0 ${cx - r} ${cy} Z`;

function starPath(): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 9.5 : 4.1;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(12 + r * Math.cos(a)).toFixed(2)} ${(12.6 + r * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join(' L')} Z`;
}

const micBody = 'M12 2.5 A3 3 0 0 1 15 5.5 V11 A3 3 0 0 1 9 11 V5.5 A3 3 0 0 1 12 2.5 Z';

export const ICONS: Readonly<Record<string, readonly IconElement[]>> = Object.freeze({
  hash: [{ d: 'M9.5 3 L7.5 21 M16.5 3 L14.5 21 M4 9 H21 M3 15 H20' }],
  chevronDown: [{ d: 'M6 9.5 L12 15.5 L18 9.5' }],
  chevronRight: [{ d: 'M9.5 6 L15.5 12 L9.5 18' }],
  close: [{ d: 'M6 6 L18 18 M18 6 L6 18' }],
  minus: [{ d: 'M5 12 H19' }],
  plus: [{ d: 'M12 5 V19 M5 12 H19' }],
  pencil: [{ d: 'M4 20 L5 15 L15.5 4.5 L19.5 8.5 L9 19 Z M13.5 6.5 L17.5 10.5', solid: true }],
  expand: [{ d: 'M14 4 H20 V10 M10 20 H4 V14 M20 4 L13.5 10.5 M4 20 L10.5 13.5' }],
  headphones: [
    { d: 'M4 15 V12 A8 8 0 0 1 20 12 V15' },
    {
      d: 'M4 14 H7.5 V20 H5.5 A1.5 1.5 0 0 1 4 18.5 Z M20 14 H16.5 V20 H18.5 A1.5 1.5 0 0 0 20 18.5 Z',
      solid: true,
    },
  ],
  mic: [{ d: micBody, solid: true }, { d: 'M5.5 11 A6.5 6.5 0 0 0 18.5 11 M12 17.5 V21 M9 21 H15' }],
  micOff: [
    { d: 'M9 6 V5.5 A3 3 0 0 1 15 5.5 V11 M9 9.5 V11 A3 3 0 0 0 13.5 13.6' },
    { d: 'M5.5 11 A6.5 6.5 0 0 0 16 16.2 M18.5 11 V11.5 M12 17.5 V21 M9 21 H15 M4 4 L20 20' },
  ],
  video: [
    {
      d: 'M3 7.5 A2 2 0 0 1 5 5.5 H13 A2 2 0 0 1 15 7.5 V16.5 A2 2 0 0 1 13 18.5 H5 A2 2 0 0 1 3 16.5 Z',
      solid: true,
    },
    { d: 'M15 10.5 L21 7 V17 L15 13.5 Z', solid: true },
  ],
  screen: [
    { d: 'M5 4 H19 A2 2 0 0 1 21 6 V15 A2 2 0 0 1 19 17 H5 A2 2 0 0 1 3 15 V6 A2 2 0 0 1 5 4 Z' },
    { d: 'M8 20.5 H16 M12 17 V20.5' },
  ],
  hand: [
    {
      d: 'M7.5 12.5 V7 A1.3 1.3 0 0 1 10.1 7 V11 V4.8 A1.3 1.3 0 0 1 12.7 4.8 V11 V5.8 A1.3 1.3 0 0 1 15.3 5.8 V11.5 V8.5 A1.3 1.3 0 0 1 17.9 8.5 V15 A6 6 0 0 1 11.9 21 H11.5 A6 6 0 0 1 6.6 18.4 L3.9 14.6 A1.3 1.3 0 0 1 6 13 L7.5 14.8 Z',
      solid: true,
    },
  ],
  smile: [
    { d: circle(12, 12, 9), solid: true },
    { d: 'M8 14 Q12 18 16 14' },
    { d: circle(9, 10, 1.1), dot: true },
    { d: circle(15, 10, 1.1), dot: true },
  ],
  more: [
    { d: circle(12, 5, 1.8), dot: true },
    { d: circle(12, 12, 1.8), dot: true },
    { d: circle(12, 19, 1.8), dot: true },
  ],
  list: [
    { d: 'M9 6 H20 M9 12 H20 M9 18 H20' },
    { d: circle(4.8, 6, 1.2), dot: true },
    { d: circle(4.8, 12, 1.2), dot: true },
    { d: circle(4.8, 18, 1.2), dot: true },
  ],
  search: [{ d: `${circle(10.5, 10.5, 6.5)} M15.5 15.5 L21 21` }],
  star: [{ d: starPath(), solid: true }],
  heart: [
    {
      d: 'M12 20.5 C4.5 15 3 11.5 3 8.6 A4.6 4.6 0 0 1 12 7 A4.6 4.6 0 0 1 21 8.6 C21 11.5 19.5 15 12 20.5 Z',
      solid: true,
    },
  ],
  check: [{ d: 'M5 12.5 L10 17.5 L19 7' }],
  checkSquare: [
    {
      d: 'M7 3.5 H17 A3.5 3.5 0 0 1 20.5 7 V17 A3.5 3.5 0 0 1 17 20.5 H7 A3.5 3.5 0 0 1 3.5 17 V7 A3.5 3.5 0 0 1 7 3.5 Z',
    },
    { d: 'M8 12.5 L11 15.5 L16.5 9' },
  ],
  square: [
    {
      d: 'M7 3.5 H17 A3.5 3.5 0 0 1 20.5 7 V17 A3.5 3.5 0 0 1 17 20.5 H7 A3.5 3.5 0 0 1 3.5 17 V7 A3.5 3.5 0 0 1 7 3.5 Z',
      solid: true,
    },
  ],
  doc: [
    { d: 'M6 3 H14 L19 8 V19.5 A1.5 1.5 0 0 1 17.5 21 H6 Z', solid: true },
    { d: 'M14 3 V8 H19 M9 13 H16 M9 17 H14' },
  ],
  canvas: [
    { d: 'M5 4 H19 A2 2 0 0 1 21 6 V18 A2 2 0 0 1 19 20 H5 A2 2 0 0 1 3 18 V6 A2 2 0 0 1 5 4 Z' },
    { d: 'M7 15.5 L10.5 11 L13.5 14 L17 8.5' },
  ],
  thread: [
    {
      d: 'M6 4 H18 A2 2 0 0 1 20 6 V14 A2 2 0 0 1 18 16 H11 L7 20 V16 H6 A2 2 0 0 1 4 14 V6 A2 2 0 0 1 6 4 Z',
      solid: true,
    },
    { d: 'M8 8.5 H16 M8 12 H13' },
  ],
  bell: [{ d: 'M6 16.5 V11 A6 6 0 0 1 18 11 V16.5 L20 18.5 H4 Z', solid: true }, { d: 'M10 21.5 H14' }],
  send: [{ d: 'M3 11 L21 3.5 L14 21 L11 13.5 Z M21 3.5 L11 13.5', solid: true }],
  user: [
    { d: circle(12, 8, 4), solid: true },
    { d: 'M4.5 21 C4.5 16.5 8 14.5 12 14.5 C16 14.5 19.5 16.5 19.5 21 Z', solid: true },
  ],
  users: [
    { d: circle(9, 8, 3.6), solid: true },
    { d: 'M2.5 20.5 C2.5 16.5 5.5 14.5 9 14.5 C12.5 14.5 15.5 16.5 15.5 20.5 Z', solid: true },
    { d: 'M15.5 4.7 A3.4 3.4 0 0 1 15.5 11.3 M18 14.8 C20.3 15.6 21.5 17.6 21.5 20.5' },
  ],
  record: [{ d: circle(12, 12, 6.5), dot: true }],
});

export const ICON_NAMES: readonly string[] = Object.freeze(Object.keys(ICONS));

export function isIconName(name: string): boolean {
  return Object.hasOwn(ICONS, name);
}

/** Elements of an icon; unknown names fall back to the plain square so a typo never throws. */
export function iconElements(name: string): readonly IconElement[] {
  return Object.hasOwn(ICONS, name)
    ? (ICONS[name] as readonly IconElement[])
    : (ICONS.square as readonly IconElement[]);
}
