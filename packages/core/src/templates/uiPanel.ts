import type { TemplateManifest } from './types';

const num = (
  label: string,
  description: string,
  min: number,
  max: number,
  def: number,
  step = 1,
): TemplateManifest['fields'][string] => ({
  type: 'number',
  min,
  max,
  step,
  default: def,
  label,
  description,
});

const color = (label: string, description: string, def: string): TemplateManifest['fields'][string] => ({
  type: 'color',
  default: def,
  label,
  description,
});

export const uiPanel: TemplateManifest = {
  id: 'uiPanel',
  name: 'UI Panel',
  description:
    'A rounded app-UI panel or card (chat window, menu, dialog, call bar, side panel, document) built from one `content` markup, one row per line. Sizes are in frame pixels at 1920x1080; use `scale` to enlarge. ' +
    'Rows: `# Title`, `## Sub`, text, `~muted~`, `**bold**`, `@Mention`, `:icon:` (any icon name); `@avatar:2 **Name** ~time~ | Message` (or `@img:<assetId>`); `@img:<assetId>` and `@avatar:<n>` also work anywhere in a row, several per row (call tiles: `@img:<id> **Ada**   @img:<id> **Kofi**`); an unresolved id shows a placeholder, never its text; ' +
    '`[ ] Task`, `[x] Done`, `- item`; `> Menu item`, `>> Highlighted item`; `(Cancel) (*Primary*) (!Danger!)` buttons, `{mic video | hand}` icon toolbar, `[[Pill: Off v]]` pill (a row may mix these, and they may follow text on the same row: `Ready? (Cancel) (*Start*)`, `**Title** {minus plus}`); ' +
    '`--- New` divider; `[card :canvas: **Title** ~subtitle~]` attachment card. Unknown syntax shows as plain text. Full guide: docs/ui-markup.md.',
  category: 'Interface',
  defaultDurationInFrames: 120,
  tags: [
    'ui',
    'panel',
    'chat',
    'message',
    'menu',
    'dialog',
    'card',
    'window',
    'document',
    'toolbar',
    'interface',
  ],
  examples: [
    {
      title: 'Channel header with a message',
      props: {
        width: 1100,
        content:
          ':hash: **launch-plans** ~48 members~\n---\n@avatar:2 **Maya** ~11:42 AM~ | Draft is ready, @Sam can you review?\n@avatar:5 **Sam** ~11:44 AM~ | On it :check:',
        revealStagger: 8,
      },
    },
    {
      title: 'Dropdown menu with a hovered item',
      props: {
        width: 520,
        fontSize: 32,
        content:
          '> :pencil: Rename channel\n> :users: Invite people\n> :star: Add to favourites\n> :bell: Mute notifications\n---\n> :close: Leave channel',
        highlightRow: 3,
        highlightAt: 40,
        enter: 'pop',
      },
    },
    {
      title: 'Confirm dialog',
      props: {
        width: 760,
        chrome: 'header',
        title: 'Leave channel?',
        content:
          'You will stop getting messages from this channel. You can rejoin at any time.\n\n(Cancel) (!Leave!)',
      },
    },
    {
      title: 'Call footer bar with a Leave button',
      props: {
        width: 1300,
        radius: 60,
        fontSize: 32,
        background: '#1f2430',
        textColor: '#f4f4f6',
        mutedColor: '#9aa0ae',
        borderColor: '#343b4b',
        content: '{mic video screen smile | hand} [[Call: On v]] (!Leave!)',
      },
    },
    {
      title: 'Thread panel with an attachment card',
      props: {
        width: 820,
        chrome: 'header',
        title: 'Thread',
        content:
          '@avatar:3 **Priya** ~9:03 AM~ | Notes from the sync are in the doc.\n--- New\n@avatar:6 **Leo** ~9:10 AM~ | Thanks, adding my part now.\n[card :canvas: **Sprint notes** ~Last viewed today~]',
        revealStagger: 10,
      },
    },
    {
      title: 'Notes document with icons and a checkbox',
      props: {
        width: 1000,
        chrome: 'window',
        title: 'Notes',
        content:
          '# Sprint notes\n:star: **Summary**\nShip the new onboarding flow, ping @Maya for copy.\n[x] Write the announcement\n[ ] Record the demo\n- Collect feedback from the beta group',
        revealStagger: 8,
      },
    },
  ],
  fields: {
    content: {
      type: 'text',
      default:
        ':hash: **launch-plans** ~48 members~\n---\n@avatar:2 **Maya** ~11:42 AM~ | Draft is ready, @Sam can you review?\n@avatar:5 **Sam** ~11:44 AM~ | On it :check:',
      maxLength: 512,
      multiline: true,
      label: 'Content (markup)',
      description:
        'One row per line: # Title, text, ~muted~, **bold**, @Mention, :icon:, @avatar:2 **Name** | message, [ ]/[x] task, - item, > menu, (Button), {icons}, [[Pill v]], --- New, [card ...]. See docs/ui-markup.md.',
    },
    chrome: {
      type: 'enum',
      values: ['none', 'window', 'header'],
      default: 'none',
      label: 'Chrome',
      description:
        'Frame around the rows: none, window (traffic-light dots and title bar) or header (bold title row).',
    },
    title: {
      type: 'text',
      default: 'Untitled',
      maxLength: 80,
      multiline: false,
      label: 'Title',
      description: 'Title shown by the window title bar or the header row; ignored when chrome is none.',
    },
    closeButton: {
      type: 'boolean',
      default: true,
      label: 'Close button',
      description: 'Show a close x at the right of the header row (chrome header only).',
    },
    width: num(
      'Width',
      'Panel width in frame pixels (1920x1080 frame); 900-1400 is typical, never below 600.',
      120,
      3000,
      1100,
    ),
    height: num('Height', 'Panel height in pixels; 0 fits the height to the rows.', 0, 3000, 0),
    x: num(
      'X offset',
      'Horizontal position in pixels from the frame centre; positive is right.',
      -3000,
      3000,
      0,
    ),
    y: num(
      'Y offset',
      'Vertical position in pixels from the frame centre; positive is down.',
      -3000,
      3000,
      0,
    ),
    radius: num('Corner radius', 'Corner radius of the panel in pixels.', 0, 200, 24),
    padding: num('Padding', 'Space between the panel edge and the rows in pixels.', 0, 200, 32),
    shadow: num('Shadow', 'Drop shadow strength from 0 (none) to 1 (strong).', 0, 1, 0.5, 0.05),
    background: color('Background', 'Panel fill colour.', '#ffffff'),
    textColor: color('Text colour', 'Colour of normal text and icons.', '#1d1c1d'),
    mutedColor: color('Muted colour', 'Colour of ~muted~ text such as times and subtitles.', '#6b6f76'),
    accentColor: color(
      'Accent colour',
      'Colour of @mentions, primary buttons, checked boxes and highlighted rows.',
      '#2563eb',
    ),
    dangerColor: color('Danger colour', 'Colour of (!danger!) buttons.', '#dc2626'),
    borderColor: color('Border colour', 'Colour of dividers, card and pill outlines.', '#e3e5e8'),
    titleBarColor: color('Title bar colour', 'Fill of the window title bar or header row.', '#f3f4f6'),
    fontFamily: {
      type: 'enum',
      values: ['Figtree', 'Lato', 'Inter', 'Plus Jakarta Sans'],
      default: 'Figtree',
      label: 'Font',
      description: 'Bundled font family for all rows.',
    },
    fontSize: num(
      'Font size',
      'Base text size in pixels; icons, avatars and spacing scale with it. On 1920x1080 panel text is 30-40 px.',
      12,
      120,
      30,
    ),
    scale: num(
      'Scale',
      'Zooms the whole panel (chrome, text, icons, avatars, radius, shadow) around its centre; 1 is normal, 2 is double size.',
      0.25,
      4,
      1,
      0.05,
    ),
    enter: {
      type: 'enum',
      values: ['none', 'rise', 'pop', 'fade'],
      default: 'rise',
      label: 'Enter animation',
      description: 'How the panel appears: rise (from below with overshoot), pop (scale), fade, or none.',
    },
    enterStart: num('Enter start', 'Frame (clip-local) where the panel starts to appear.', 0, 3000, 0),
    enterFrames: num(
      'Enter length',
      'Length of the enter animation in frames (30 frames are one second).',
      1,
      120,
      20,
    ),
    revealStagger: num(
      'Row stagger',
      'Frames between one row appearing and the next; 0 shows all rows with the panel.',
      0,
      60,
      0,
    ),
    highlightRow: num(
      'Highlight row',
      'Row number to turn accent-coloured like a hovered menu item (1 = first line); 0 for none.',
      0,
      60,
      0,
    ),
    highlightAt: num(
      'Highlight at',
      'Frame (clip-local) where the highlight row turns to the accent colour.',
      0,
      3000,
      30,
    ),
  },
};
