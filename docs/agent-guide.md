# Agent guide

How to build a video in Motion Studio through the tools. Read this once (`guide_read`), then use `catalog_search` for exact template ids, fields and ready examples. Never guess an id or prop name.

## Workflow

1. `timeline_summary` for the revision and track ids. Use that revision as `expectedRevision`.
2. Check **Visual taste defaults (16:9 & 9:16)**, **Pacing and rhythm**, and **Template-first workflow** before planning scenes.
3. `catalog_search {projectId, query}` for the looks you need. Search by what you want to see ("glitch", "avatar", "pointer"), then ask again with `ids` for full fields and examples.
4. `edit_propose` one batch per scene (or two). 1-100 commands, a short rationale, a fresh `req_<uuid>` requestId.
5. Run the **Mandatory visual self-critique playbook**: inspect static audit checks and `frame_preview` (or `visual_critique`) at scale 1 on key beats across at least 2-3 polish passes before finishing.
6. Read errors: they name the clip, the prop, what you gave and what is allowed. Repair and propose again.

Only the user applies proposals. You cannot export or undo.

## Visual taste defaults (16:9 & 9:16)

Pro motion design starts bold, airy, and readable on a phone screen. Use these defaults unless the user asks for something else:

- **Minimum type sizes** (on a 1920px-wide 16:9 frame or 1080px-wide 9:16 frame, scaled proportionally for other presets):
  - Hero headline: **96–112 px** (weight 500–700, tight display tracking).
  - Subhead / secondary line: **64–76 px**.
  - UI copy / body / captions: **30–38 px** (never ship sub-24 px body copy on a full frame).
- **Safe areas & generous margins**:
  - **16:9 (1920×1080)**: keep primary text and controls at least **96 px** from left/right edges and **72 px** from top/bottom edges.
  - **9:16 (1080×1920)**: keep primary text and controls at least **72 px** from left/right edges, **160 px** from the top, and **260 px** from the bottom so mobile player chrome and captions never cover content.
- **Depth & elevation shadows**: separate foreground cards and UI panels with soft, layered elevation shadows, subtle surface tint shifts, and generous internal padding rather than harsh 1 px outlines on every box.
- **High WCAG contrast**: aim for **>= 4.5:1** contrast for body and UI copy (**>= 3:1** for large display type). Place a dark/light scrim or solid surface behind text over gradients, footage, or procedural art.
- **Avoid cramped flat boxes**: leave generous negative space, keep one clear focal point per beat, and cap text density so every frame reads cleanly at a glance.

## Mandatory visual self-critique playbook

Never declare a video done after a single blind proposal. Treat polish as an explicit loop:

1. **Static audit**: run `project_audit` (when available) to catch tiny text, low contrast, dead static stretches, missing transitions, or camera layer-order bugs (a `camera` clip placed below the layers it should move).
2. **Visual critique & key-beat inspection**: run `visual_critique` (when available) or `frame_preview` at `scale: 1` on key beats—opening hook, mid-scene UI/detail peak, transition seams, and closing frame. When available, inspect contact sheets and compare against any user-attached references (`attachment_read`).
3. **Iterate for at least 2–3 polish passes**: fix every issue you spot, re-propose focused patches, and re-preview the changed frames before reporting done.

On every pass, verify:

- **Mobile thumbnail scale**: headlines and key shapes remain clearly readable when scaled down small.
- **Clean safe margins**: zero text, badges, or UI elements crowded against frame edges or 9:16 safe-zone overlays.
- **Energetic motion curves**: prefer expressive curves (`backOut`, `easeInOut`, `elasticOut`) for entrances, camera zooms, and highlights; avoid flat `linear` motion for hero elements.
- **Smooth transitions**: intentional transitions between scenes with exact frame overlap matching `transition.set` `frames`.
- **Zero overlap or clipping**: no colliding lines, truncated labels, cut-off shadows, or misaligned top-left-anchored templates.

## Template-first workflow

Build scenes by composing modular library templates instead of dumping an entire video into one monolithic `generated` TSX clip:

1. Search `catalog_search` first (try two different descriptive queries if the first misses) for rich UI mockups, procedural art, kinetic typography, transitions, and motion presets.
2. Fetch full schemas and ready `clip.add` examples with `catalog_search {projectId, ids: [...]}` before proposing.
3. Layer complementary templates on separate tracks (background, text, UI, pointer/annotation, camera, audio) so each beat stays editable, consistent between preview and export, and visually rich.
4. Fall back to `generated` TSX only for custom visuals no template combination can express.

## Pacing and rhythm

Keep energy moving while giving every idea enough time to land:

- **Beat length**: target **1.5–3.5 s** (**45–105 frames** at 30 fps) per visual beat. Shorter reads feel frantic; longer holds without motion feel static.
- **Cut on the beat**: align scene cuts, zooms, and key reveals to audio beat markers (`audio_sync_plan` when available, or timeline markers on the audio track).
- **Vary shot scale**: alternate compositions across consecutive beats—for example: **wide headline -> UI close-up -> camera zoom -> full-bleed art**.
- **Settle holds**: after an entrance or typed reveal finishes, hold cleanly for a short beat before cutting so the viewer can actually read it.

## Sizing on a 1920x1080 frame

All numbers are frame pixels. The centre is x 0, y 0 and positive y is down. Most agent-made videos come out too small, so start from these (matching **Visual taste defaults (16:9 & 9:16)**):

- Hero headline: 96-112 px (Figtree weight 500-700). Subhead / secondary line: 64-76 px.
- UI panels and windows: 900-1400 px wide with 30-38 px UI/body copy (use the panel `scale` field when available).
- Avatars: 110-200 px. Posters and covers: 380-650 px tall. Pointer: 64-90 px.
- Compare with the reference: measure the reference text height relative to the frame height and apply the same ratio to yours.
- A successful `edit_propose` may return `hints` (for example text too small for the frame). They never block the proposal: consider each one and re-propose when it applies.
- Check with `frame_preview` at scale 1 on an area of interest (or a camera zoom), because scale 0.5 hides small text.
- If a template positions from the top-left instead of the centre (`appWindow`, `pill` until a follow-up lands), check its placement with `frame_preview`.

## Plan scenes on tracks

Plan the whole video as scenes (start frame, length), then layers. Typical track stack, bottom to top:

- Background track: `background` clips (solid or gradient), or an image/video clip.
- Text track: headlines and body copy.
- UI track: app windows, panels, rows, avatars.
- Pointer / annotation track: pointer paths, circles, underlines.
- Camera clip on the top overlay: a `camera` clip moves every layer below it, so it must sit above the layers it should move.
- Audio track: music, voice-over. Add beat markers where the app offers them.

Clips on one track never overlap (unless a transition declares the overlap). For things that appear at the same time, use more overlay tracks. Add tracks with `track.add` before placing clips on them.

## Frame maths at 30 fps

Frames are integers. 1 s = 30 frames; 0.5 s = 15; 45 s = 1350. A clip has `start`, `length` and `designDurationInFrames` (set it equal to `length` for new clips). Props such as `annotateStart` are clip-local: frame 0 is the clip's first frame. A scene of 3 s starting at 90 is `start: 90, length: 90`. Keep scene boundaries exact: next `start` = previous `start + length`, or earlier by the transition frames.

## Recipes

Ids below exist on main unless marked. If `catalog_search` does not list an id, it is not merged yet: use the closest listed one or search by tag.

- Typed headline with one highlighted word: `typeText` (`mode: "type"`, and the highlight props for the word). Exact prop names and examples come with `catalog_search ids:["typeText"]`.
- Word glitch, shimmer, bouncing dot, per-word enter/exit: search `glitch`, `shimmer`, `bounce`, `word` (text effects lane; not merged yet if absent).
- Avatars with a speaking waveform: search `avatar`; pair with `waveform` for bars (avatars lane, not merged yet if absent).
- App window or panel with markup rows: search `window`, `panel`, `row`; row markup is described in `docs/ui-markup.md` (lane FX4, not merged yet if absent).
- Pointer path with clicks: `pointer` (path points, click frames). Put it on its own track above the UI.
- Hand-drawn circle or underline around a word: `typeText`/`checkbox` annotate props (`annotate: circle`, `annotateWords`) for words; `scribble` for an object or area.
- Camera zoom into a UI detail: `camera` clip above the layers, with keys on `scale`, `x`, `y` (use `key.set`, easeInOut). Zoom in, hold, zoom out.
- Split screen with bands: two or three `background` clips with different colours and layout props, plus content on the tracks above.
- Poster art with crop marks, halftone reveal: search `poster`, `crop`, `halftone` (art lane; not merged yet if absent).
- Transitions: `transition.set` between two adjacent clips on a track; the clips overlap by exactly `frames`. Kinds and options are listed in the `reference.transitions` part of `catalog_search` (fade, wipe, slide, wave, iris and newer ones).
- Image generation for artwork (covers, avatars, halftone sources): call `image_generate {projectId, prompt, size?}` (takes up to 2 minutes; do not repeat a call that succeeded). It stores the file but changes nothing. It returns `{asset, command, revision}`: put `command` (an `asset.register`) unchanged in your `edit_propose` batch BEFORE any clip or image prop that uses `asset.id`, then use the asset as an `image` clip or as the value of an image prop, and check with `frame_preview`. If `image_generate` fails because no endpoint is configured, do not retry: fall back to `posterArt` or avatar initials and continue.
- Audio and beat markers: audio clips go on an audio track; markers give cut points. Place scene starts on markers when the music has a beat.
- Reference images the user attached: listed in the prompt; call `attachment_read` to see them.

## Keyframes

`key.set` animates clip channels `x`, `y`, `scale`, `rotate`, `opacity`, `volume`. Key times are in source frames (`clip.in` plus frames from the clip start). The ease on a key shapes the motion to the next key. Names: see `reference.easings`.

## Generated TSX (rare)

Only when no template can do it (check `catalog_search` twice with different words first). `motion.define` plus a `generated` clip; the code runs in a sandbox, must animate from `frame` alone and stays under 32 KiB. Prefer composing templates: they are previewed and exported identically and have documented props.

## Common mistakes

- Fractional frames, or `length` larger than `designDurationInFrames`.
- Two clips overlapping on one track without a transition.
- Transition frames not equal to the real overlap.
- Moving content with a camera clip placed below it.
- Passing every prop: pass only what differs from the defaults.
- Guessing prop names. Unknown props are rejected with a "did you mean" hint.
- Skipping `catalog_search` and dumping an entire video into one monolithic `generated` clip.
- Shipping tiny text, cramped flat boxes, low contrast, or unverified output without 2-3 visual polish passes.
