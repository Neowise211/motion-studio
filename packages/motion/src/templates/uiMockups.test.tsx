import { materializeProps, TEMPLATE_CATALOG } from '@motion-studio/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BrowserFrame } from './BrowserFrame';
import { ChatThread } from './ChatThread';
import { DocCanvas } from './DocCanvas';
import { VideoCall } from './VideoCall';

const stage = { duration: 150, fps: 30, width: 1920, height: 1080 };

type PropsPatch = Record<string, string | number | boolean>;

function renderTemplate(
  id: 'browserFrame' | 'chatThread' | 'videoCall' | 'docCanvas',
  frame: number,
  patch: PropsPatch = {},
  assetUrls: Record<string, string> = {},
): string {
  const fields = TEMPLATE_CATALOG[id]?.fields ?? {};
  const props = materializeProps(fields, patch) as PropsPatch;
  switch (id) {
    case 'browserFrame':
      return renderToStaticMarkup(
        <BrowserFrame {...stage} frame={frame} props={props} assetUrls={assetUrls} />,
      );
    case 'chatThread':
      return renderToStaticMarkup(
        <ChatThread {...stage} frame={frame} props={props} assetUrls={assetUrls} />,
      );
    case 'videoCall':
      return renderToStaticMarkup(<VideoCall {...stage} frame={frame} props={props} assetUrls={assetUrls} />);
    case 'docCanvas':
      return renderToStaticMarkup(<DocCanvas {...stage} frame={frame} props={props} assetUrls={assetUrls} />);
  }
}

describe('UI mockup kit templates', () => {
  it('registers all four templates with 1080p proportions and Interface category', () => {
    const expected: Record<string, number> = {
      browserFrame: 1360,
      chatThread: 1180,
      videoCall: 1400,
      docCanvas: 1240,
    };
    for (const [id, defaultWidth] of Object.entries(expected)) {
      const manifest = TEMPLATE_CATALOG[id];
      expect(manifest, id).toBeDefined();
      expect(manifest?.category).toBe('Interface');
      expect(manifest?.fields.width).toMatchObject({ default: defaultWidth });
      expect(manifest?.fields.scale).toMatchObject({ min: 0.25, max: 4, default: 1 });
      expect((manifest?.examples ?? []).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('renders every example of all four templates cleanly across frames', () => {
    for (const id of ['browserFrame', 'chatThread', 'videoCall', 'docCanvas'] as const) {
      const manifest = TEMPLATE_CATALOG[id];
      for (const ex of manifest?.examples ?? []) {
        const last = (ex.durationInFrames ?? manifest?.defaultDurationInFrames ?? 120) - 1;
        const mid = Math.floor(last / 2);
        for (const frame of [0, mid, last]) {
          const html = renderTemplate(id, frame, ex.props as PropsPatch);
          expect(html.length).toBeGreaterThan(200);
        }
      }
    }
  });

  it('renders deterministically for identical inputs', () => {
    for (const id of ['browserFrame', 'chatThread', 'videoCall', 'docCanvas'] as const) {
      const a = renderTemplate(id, 42, { enter: 'rise' });
      const b = renderTemplate(id, 42, { enter: 'rise' });
      expect(a).toBe(b);
    }
  });

  it('never renders raw internal asset IDs as visible text when unresolved', () => {
    const bf = renderTemplate('browserFrame', 30, { contentImage: 'ast_secret_ui_01' }, {});
    expect(bf).not.toContain('ast_secret_ui_01');
    expect(bf).toContain('data-testid="bf-placeholder-art"');

    const vc = renderTemplate(
      'videoCall',
      30,
      {
        layout: 'screenShare',
        shareImage: 'ast_share_missing_99',
        participants: 'Maya | #3b82f6 | true | false | ast_avatar_missing_77\nRavi | #10b981 | false | false',
      },
      {},
    );
    expect(vc).not.toContain('ast_share_missing_99');
    expect(vc).not.toContain('ast_avatar_missing_77');
    expect(vc).not.toContain('<img');
  });

  it('browserFrame supports chrome modes, themes, sidebar, traffic lights, and caption', () => {
    const browser = renderTemplate('browserFrame', 40, {
      showChrome: 'browser',
      theme: 'light',
      showSidebar: true,
      caption: 'Review board',
      tabs: 'Overview, Covers, Notes',
      activeTab: 2,
    });
    expect(browser).toContain('data-chrome="browser"');
    expect(browser).toContain('data-testid="bf-url-bar"');
    expect(browser).toContain('data-testid="bf-active-tab"');
    expect(browser).toContain('data-testid="bf-sidebar"');
    expect(browser).toContain('data-testid="bf-caption"');
    expect(browser).toContain('Review board');

    const win = renderTemplate('browserFrame', 40, {
      showChrome: 'window',
      theme: 'glass',
      showTrafficLights: false,
    });
    expect(win).toContain('data-chrome="window"');
    expect(win).toContain('data-theme="glass"');
    expect(win).not.toContain('data-testid="bf-traffic-lights"');
    expect(renderTemplate('browserFrame', 40, { showChrome: 'minimal', theme: 'gradient' })).toContain(
      'data-testid="bf-minimal-bar"',
    );
  });

  it('chatThread staggers messages, groups same-sender rows, shows divider/reactions/card/typing, and highlights card', () => {
    const early = renderTemplate('chatThread', 0, { enter: 'none', staggerFrames: 14 });
    const mid = renderTemplate('chatThread', 30, { enter: 'none', staggerFrames: 14 });
    const late = renderTemplate('chatThread', 120, { enter: 'none', staggerFrames: 14, highlightCardAt: 90 });

    expect(early).not.toBe(mid);
    expect(mid).not.toBe(late);
    expect(early).toContain('data-grouped="true"');
    expect(late).toContain('data-testid="chat-divider"');
    expect(late).toContain('data-testid="chat-reaction"');
    expect(late).toContain('data-testid="chat-typing"');
    expect(late).toContain('data-highlighted="true"');
    expect(renderTemplate('chatThread', 40, { highlightCardAt: 90 })).toContain('data-highlighted="false"');
  });

  it('videoCall toggles status pill with recording dot, highlights Leave, exits participant, and animates waveform', () => {
    const before = renderTemplate('videoCall', 20, {
      enter: 'none',
      statusLabel: 'Notes: Off',
      statusActive: false,
      statusToggleAt: 45,
      leaveHighlightAt: 70,
      participantLeaveIndex: 2,
      participantLeaveAt: 80,
    });
    const afterToggle = renderTemplate('videoCall', 50, {
      enter: 'none',
      statusLabel: 'Notes: Off',
      statusActive: false,
      statusToggleAt: 45,
      leaveHighlightAt: 70,
      participantLeaveIndex: 2,
      participantLeaveAt: 80,
    });
    const afterLeave = renderTemplate('videoCall', 96, {
      enter: 'none',
      statusLabel: 'Notes: Off',
      statusActive: false,
      statusToggleAt: 45,
      leaveHighlightAt: 70,
      participantLeaveIndex: 2,
      participantLeaveAt: 80,
    });

    expect(before).toContain('Notes: Off');
    expect(before).not.toContain('data-testid="vc-recording-dot"');
    expect(before).toContain('data-highlighted="false"');

    expect(afterToggle).toContain('Notes: On');
    expect(afterToggle).toContain('data-testid="vc-recording-dot"');
    expect(afterToggle).toContain('data-active="true"');
    expect(afterToggle).toContain('data-highlighted="false"');
    expect(afterToggle).not.toBe(before);

    expect(afterLeave).toContain('data-highlighted="true"');
    expect(afterLeave).toContain('data-leaving="true"');
    expect(afterLeave).toContain('data-testid="vc-waveform"');
  });

  it('videoCall supports grid, spotlight, and screenShare layouts', () => {
    expect(renderTemplate('videoCall', 30, { layout: 'grid' })).toContain('data-layout="grid"');
    expect(renderTemplate('videoCall', 30, { layout: 'spotlight' })).toContain('data-layout="spotlight"');
    const share = renderTemplate('videoCall', 30, { layout: 'screenShare', shareTitle: 'Draft deck' });
    expect(share).toContain('data-testid="vc-share-stage"');
    expect(share).toContain('Draft deck');
  });

  it('docCanvas animates checkbox draw-on at checkAt, highlights phrases, and applies scrollY', () => {
    const before = renderTemplate('docCanvas', 20, { enter: 'none', checkAt: 45, scrollY: 0 });
    const mid = renderTemplate('docCanvas', 50, { enter: 'none', checkAt: 45, scrollY: 40 });
    const after = renderTemplate('docCanvas', 90, { enter: 'none', checkAt: 45, scrollY: 120 });

    expect(before).toContain('1 / 3 done');
    expect(before).toContain('stroke-dashoffset="1"');
    expect(before).toContain('translateY(0px)');
    expect(before).toContain('data-testid="doc-highlight"');
    expect(before).toContain('data-testid="doc-tag-pill"');
    expect(before).toContain('data-testid="doc-attendee"');

    expect(mid).not.toBe(before);
    expect(mid).toContain('translateY(-40px)');

    expect(after).toContain('3 / 3 done');
    expect(after).toContain('translateY(-120px)');
    expect(after).not.toContain('data-checked="false"');
  });

  it('uses generic names only with zero brand references in defaults and examples', () => {
    const banned =
      /\b(slack|zoom|google|apple|macos|notion|figma|linear|discord|microsoft teams|google chrome|safari)\b/i;
    for (const id of ['browserFrame', 'chatThread', 'videoCall', 'docCanvas'] as const) {
      const manifest = TEMPLATE_CATALOG[id];
      const serialized = JSON.stringify({
        name: manifest?.name,
        description: manifest?.description,
        tags: manifest?.tags,
        defaults: materializeProps(manifest?.fields ?? {}),
        examples: manifest?.examples,
      });
      expect(banned.test(serialized), `${id} should contain zero brand names`).toBe(false);
    }
  });
});
