# Effects audit: what a 45-second product promo needs

A private reference video (a 45-second, 16:9, 28-shot product promo; not in the repo) was used as a test of which visuals Motion Studio can make. It was checked frame by frame (4 frames per second, 180 stills). Every technique it uses is listed below with a generic name, how the app covered it **before** this round (2026-12-20 midday, main at #55), and the reusable feature that covers it **after**.

The goal is not a remake by hand: any agent (Claude Code, Codex, an OpenAI-compatible model) should be able to build such a video through the agent chat or MCP, by picking templates, props, keyframes and transitions from the catalog, without hand-written components.

Legend: **have** = a reusable, documented feature; **partly** = possible, but only with workarounds, generated TSX or a poor match; **missing** = no way without hand-written code.

## Text

| # | Technique (where it appears) | Before | After |
|---|---|---|---|
| T1 | Typing with a blinking caret, character by character (shots 1, 3, 9, 13, 16, 18, 21) | have: `typeText` mode `type` | have |
| T2 | One or two words in a highlight colour; a word that turns from highlight to body colour at a set frame (1, 3, 8, 9, 19, 20, 21, 24) | have: `highlight`, `highlight2`, `highlightUntil` | have |
| T3 | Gradient-filled headline word (17) | have: `gradient` | have |
| T4 | Picture inside the letters (an image showing through a word that then becomes a gradient) (17) | missing | `typeText` `fill: image` (#66) |
| T5 | Glitch strike on a word: slice offsets, RGB split, a bright strike line (17, 20) | missing | `typeText` `fx: glitch` (#66) |
| T6 | Shimmer / ripple passing through a word (19) | missing | `typeText` `fx: shimmer` (#66) |
| T7 | Small dot bouncing over a word (3) | missing | `typeText` `fx: bounceDot` (#66) |
| T8 | Small speech waveform trailing the typing caret (1) | missing | `typeText` `cursorStyle: waveform` (#66) |
| T9 | Words rise or pop in one by one with overshoot; letters bob (5, 12) | partly: `mode: words` fades only | `typeText` `enter: rise / pop / bounce / blur` (#64) |
| T10 | A word collapses into a thin line and the next word unfolds out of a line (4, 18, 19) | missing | `typeText` `exit: collapse`, `enter: unfold` (#64) |
| T11 | Words spread apart to make room for images left and right (12) | missing | `typeText` `exit: spread` (#64) |
| T12 | Words drift apart and fade (25), letters scatter (16) | missing | `typeText` `exit: scatter / fall` (#64) |
| T13 | Line exits upward through a mask (12) | partly: y and opacity keys, no mask | `typeText` `exit: up` (#64) |
| T14 | One word grows big, then the sentence forms around it (25, 26) | partly: two clips and scale keys | `typeText` emphasis (`emphasisWords`, `emphasisScale`, `emphasisAt`) (#64) |
| T15 | Typed line that shrinks and moves to the top (9) | have: clip `scale` and `y` keyframes | have (plus easing presets, #59) |
| T16 | Hand-drawn circle or underline that stays on a phrase (24) | have: `typeText`/`checkbox` `annotate` (#47) | have |

## Shapes, indicators and audio visuals

| # | Technique | Before | After |
|---|---|---|---|
| S1 | Gradient bar waveform (1, 10) | have: `waveform` | have |
| S2 | Waveform that grows from a flat line or collapses into one (1, 10, 11) | missing | `waveform` `grow: fromFlat / toFlat / fromCenter` (#59) |
| S3 | Thin line with a waveform blip as a divider between two halves (24) | missing | `waveform` `lineMode`, `style: line` (#59) |
| S4 | Tiny speaking waveforms beside avatars (4, 17) | missing | `avatar` `speaking`, `speakingIndicator` (#60) |
| S5 | Animated value of any template prop over time (waveform amplitude, reveal amounts) | missing: only x, y, scale, rotate, opacity, volume keyframes | keyframable number props, `key.set` channel `prop:<field>` (#69) |
| S6 | Coloured bands for a split screen, dim overlays, panels (7, 24) | partly: `background` is full-frame only | `shape` (`band`, `rect`, `roundedRect`, `circle`, `line`) (#65) |

## People

| # | Technique | Before | After |
|---|---|---|---|
| P1 | Avatar tiles that pop in with overshoot, idle, and fall away (4, 5, 17, 24) | missing (image plus keys only) | `avatar` with `enter`, `exit`, `idle` (#60) |
| P2 | Overlapping avatar stack with a count badge (6, 24) | missing | `avatarStack` (#60) |
| P3 | Video-call tiles with name chips (7, 14, 18) | missing | `avatar` (`name`, `shape`) inside a `uiPanel` window (#60, #68) |

## Interface mock-ups

| # | Technique | Before | After |
|---|---|---|---|
| U1 | App window with traffic-light dots, title bar and gradient body (7, 8, 14) | partly: generated TSX | `appWindow` (#35, centred x/y in #75); `uiPanel` `chrome: window` (#68) |
| U2 | Status pill with a record dot and chevron (8) | partly: generated TSX | `pill` (#35); `uiPanel` `[[Pill]]` (#68) |
| U3 | Channel header with icons and a message row (avatar, name, time, text) (6) | partly: generated TSX | `uiPanel` markup rows (#68) |
| U4 | Dropdown menu with a highlighted item (8) | partly: generated TSX | `uiPanel` `> item` / `>> item`, `highlightRow` (#68) |
| U5 | Confirm dialog with secondary and primary buttons (8) | partly: generated TSX | `uiPanel` `(Cancel) (*Start*)` (#68) |
| U6 | Call footer with icon buttons and a red Leave button (7, 18) | partly: generated TSX | `uiPanel` toolbar and `(!Leave!)` (#68) |
| U7 | Screen-share toolbar (minus, plus, pencil, expand, close) (15) | partly: generated TSX | `uiPanel` `{minus plus | pencil expand close}`, `icon` (#68) |
| U8 | Side panel with a "New" divider, list icon and an attachment card (22) | partly: generated TSX | `uiPanel` `--- New`, `[card ...]` (#68) |
| U9 | Notes document with icon headings, @mentions and a checkbox (23) | partly: generated TSX; `checkbox` for one line | `uiPanel` `# / :icon: / @Mention / [ ]` (#68) |
| U10 | Vector icons (headphones, pencil, star, check, list, ...) | missing | `icon` (about 30 icons) (#68) |

## Pointer and drawing

| # | Technique | Before | After |
|---|---|---|---|
| C1 | Arrow / hand / pencil pointer moving and clicking (6, 8, 15, 18, 22) | have: `pointer` (one move, one click) | have |
| C2 | One pointer visiting several targets with several clicks (8) | partly: one clip per move | `pointer` `path` waypoints with `click`, ripple (#59) |
| C3 | Pen that draws a loose circle, its tip riding the stroke, then wiggles (16) | partly: `scribble` without a pen | `scribble` `cursor: pencil`, `cursorAfter: wiggle`, `ellipseLoose` (#59) |

## Images and art

| # | Technique | Before | After |
|---|---|---|---|
| I1 | Cover image card with rounded corners and shadow (11-17, 27) | partly: image clip with keys | `imageCard` (#35) |
| I2 | Procedural magazine-cover art: a 3D-looking spiral of fins in a gradient, title and small print (11-17, 27) | missing (needed a hand-drawn component) | `posterArt` `pattern: spiral` (#65); generated images through the image model (#61) |
| I3 | Crop and registration marks around a cover (27) | missing | `cropMarks` (#65) |
| I4 | Halftone dot-screen image that rises with a ragged edge and resolves into the picture (27) | partly: generated TSX | `halftone` (#35) |
| I5 | Image generation for artwork (covers, avatars, halftone sources) | missing | image model setting, library "Generate image", MCP `image_generate` (#61) |
| I6 | Waveforms that twist into the covers (11) | missing | `rotateX`/`rotateY` keyframes and the `flip` transition (#74), with `waveform` `grow: toFlat` (#59) |

## Camera, transitions and timing

| # | Technique | Before | After |
|---|---|---|---|
| K1 | Hard cuts (10.0 s, 19.9 s, 34.8 s, 42.8 s) | have | have |
| K2 | Camera zoom and pan into a UI detail, with motion blur (8, 15, 18, 23) | have: `camera` (#42) | have |
| K3 | Pop a window out of a button (scale from a point with overshoot) (7) | partly: linear/ease keys only | easing presets `backOut`, `elasticOut`, `bounceOut` (#59) with scale/x/y keys |
| K4 | Wavy wipe whose edge is a band of light-blue halftone dots (2, 14) | partly: `wave` transition, plain edge | transition `options.edge: halftone`, `direction`, colours (#70) |
| K5 | Dark wave rising from the bottom with a bright rim (20) | partly: `wave`, no rim, fixed direction | `wave` with `direction: up`, `edge: glow` (#70) |
| K6 | Glitch, blur, push and zoom transitions | partly | have: #53 (merged) |
| K7 | Music with beat-aligned cuts | partly: audio waveform on clips (#46) | beat markers (#56) |
| K8 | Long agent sessions: build 28 scenes in one chat (turn limit, history, stacked proposals) | missing: 180 s turn, no history | turn-limit setting, chat history, `baseProposalId` chains (#73) |

## Tooling found while building the previous remake

| # | Problem | Before | After |
|---|---|---|---|
| X1 | A failed export stayed "rendering" forever | bug | fixed (#63) |
| X2 | Inspector rows show raw prop names; no help text | bug | humanized labels, field descriptions as help (#67), labels on every new field |
| X3 | Generated scene parameter named `h` broke the JSX factory | bug | fixed (#43) |
| X4 | Numeric padding/margin rejected in generated scenes | bug | fixed (#57) |
| X5 | Agents could not discover templates, props or examples without reading source | partly: `components_list` with bare fields | `catalog_search`, `guide_read`, field descriptions and examples, clearer prop errors, reference images in chat (#62, #58) |

## Agent runs (zero hand edits)

Each run gave a fresh agent only the shot list text and six reference contact sheets through the app's agent chat. A script played the user: it applied every proposal as it arrived and edited nothing. Videos stay outside the repo.

| Run | Main at | Result | Fixes it led to |
|---|---|---|---|
| Claude Code, dry runs 0-2 (integration branch) | before merges | whole video, 0 hand edits, 0 generated TSX; panels and headlines 40-60 % too small | panel `scale` and 1080p defaults (#68), sizing section in the guide (#62), `frame_preview` after apply (#73) |
| Claude Code, run 1 | #73 | 19 min, 10 proposals, 84 clips from 15 templates, 3 generated images, 0 failed tool calls, 0 hand edits | inline buttons and avatar tokens in `uiPanel` (#77) |
| Grok via the OpenAI-compatible adapter, attempt 1 | #73 | HTTP 400 on the first request | portable draft 2020-12 tool schemas and 200 tool steps per turn (#76) |
| Grok, run 1 | #76 | 5 min, 10 proposals, 65 clips, 0 hand edits; 6 rejected proposals repaired from the error messages; text too small, one raw asset id visible | 1080p `typeText` default, layout `hints` on `edit_propose`, no raw ids in `uiPanel` (#77) |
| Codex CLI, run 1 | #77 | read everything, then ended the turn: it took its read-only sandbox to mean it could not edit | preamble says edits go through `edit_propose` and the whole request belongs in one turn (#78, open) |
| Claude Code, run 2 | #77 | stopped after 3 proposals at the Claude usage limit | clear CLI failure messages (open work) |

## Remaining gaps

- Agent layout judgement: agents still place headlines smaller and denser than a designer would; the layout hints (#77) and the guide help, and a measured comparison against the reference stills would help more.
- Word-level morphs between two different texts (one word turning into the next line) are approximated with exit and enter moves.
- A true shape morph (a waveform bending into a poster) is approximated with `flip` and keyframes.
- The Codex run and the second Claude and Grok runs are pending until the open follow-up PRs are reviewed and merged.
