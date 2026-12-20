# Agent guide

How to build a video in Motion Studio through the tools. Read this once (`guide_read`), then use `catalog_search` for exact template ids, fields and ready examples. Never guess an id or prop name.

## Workflow

1. `timeline_summary` for the revision and track ids. Use that revision as `expectedRevision`.
2. `catalog_search {projectId, query}` for the looks you need. Search by what you want to see ("glitch", "avatar", "pointer"), then ask again with `ids` for full fields and examples.
3. `edit_propose` one batch per scene (or two). 1-100 commands, a short rationale, a fresh `req_<uuid>` requestId.
4. `frame_preview` with the returned proposalId at a frame inside each edited clip. Look at it. Fix and re-propose if text is cut off, overlaps or is unreadable.
5. Read errors: they name the clip, the prop, what you gave and what is allowed. Repair and propose again.

Only the user applies proposals. You cannot export or undo.

## Sizing on a 1920x1080 frame

All numbers are frame pixels. The centre is x 0, y 0 and positive y is down. Most agent-made videos come out too small, so start from these:

- Main headline: 90-110 px (Figtree weight 500-600). Secondary line: 56-72 px.
- UI panels and windows: 900-1400 px wide with 30-40 px body text (use the panel `scale` field when available).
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

## Layout recipes on 1920x1080

All coordinates are frame pixels from the centre `(0, 0)` with positive `y` pointing down (`x` in `-960..960`, `y` in `-540..540`).

- **Split screen:** two full-width `shape` clips with `kind: "band"` — top band at `y: -280`, `height: 520` (spans `-540` to `-20`) and bottom band at `y: 280`, `height: 520` (spans `20` to `540`) — plus a horizontal divider `shape` at `y: 0` (`kind: "line"`, `width: 1920`, `height: 4`, or `kind: "band"` with `height: 40` to fill the seam flush).
- **Two covers with a centred line between them:** left and right covers (`imageCard` or `posterArt`) at `x: -560` and `x: 560`, `y: 0`, `height: 520` (width `380-420` px leaves ~700 px clear in the middle). Place a short `typeText` line at `x: 0`, `y: 0`, `fontSize: 96`, `align: "center"`.
- **Avatar left and right of a headline:** two `avatar` clips with `size: 150` at `x: -620` and `x: 620`, `y: 0` (leaving ~1090 px between them; set `speaking` outward or `"none"` so waveforms stay clear). Place a short `typeText` headline at `x: 0`, `y: 0`, `fontSize: 100`, `align: "center"`.
- **Window centred with a headline above:** `typeText` headline at `x: 0`, `y: -420`, `fontSize: 96`, `vertical: "center"`, `align: "center"`, and an `appWindow` (or `uiPanel`) at `x: 0`, `y: 60`, `width: 1300`, `height: 700` (spans `y -290` to `410`, leaving room below the headline).
- **Typed headline that shrinks to the top:** start a `typeText` clip (`mode: "type"`, `fontSize: 96`) at `y: 0`, `scale: 1`, let typing finish at least `0.3 s` (9 frames at 30 fps) before moving, then keyframe both channels with `key.set` using `ease: "backOut"` on the starting key (keys take source frames, and the left key sets the curve to the next key): `scale` from `{ at: 45, value: 1, ease: "backOut" }` to `{ at: 65, value: 0.65, ease: "linear" }` and `y` from `{ at: 45, value: 0, ease: "backOut" }` to `{ at: 65, value: -400, ease: "linear" }`.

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
