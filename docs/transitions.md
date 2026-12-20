# Transitions

A transition joins two adjacent clips on one track. The clips overlap by `frames`; the later clip is revealed over the earlier one with progress 0 to 1. Create or change one with a single `transition.set` command (the same id replaces it, and the change is one undo step).

```json
{ "op": "transition.set", "transition": { "id": "trn_intro", "left": "clip_a", "right": "clip_b", "kind": "wipe", "frames": 18 } }
```

Kinds: `fade`, `wipe`, `slide`, `wave`, `iris`, `push`, `zoom`, `blur`, `glitch`, `flip`, `whipPan`, `filmBurn`, `gridWipe`, `zoomBlur`, `halftoneSpiral`.

## Options

`options` is optional and every field in it is optional. Without `options` each kind looks exactly as it always did.

| Option | Values | Meaning |
| --- | --- | --- |
| `direction` | `left`, `right`, `up`, `down` | The way the edge and the new scene **travel**. `left` is a sweep from right to left, `up` rises from the bottom. Defaults: `wipe` right, `slide` left, `push` left, `wave` up. |
| `edge` | `none`, `soft`, `glow`, `halftone`, `wavy` | Look of the boundary (`wipe`, `wave`, `iris` only). `soft` feathers it, `glow` draws a blurred rim, `halftone` draws a band of dots that shrink away from the boundary, `wavy` makes the boundary itself a moving wave. Default `none`. |
| `edgeColor` | hex, for example `#9fd8ff` | Colour of the rim or the dots at the boundary. Default `#ffffff`. |
| `edgeColor2` | hex | Colour at the far side of the band. Dots and the rim core blend `edgeColor` to `edgeColor2`. Default: same as `edgeColor`. |
| `edgeWidth` | 0 to 400 (px) | Width of the soft feather, the glow or the dot band. Default 60. |
| `waves` | 0 to 12 | Wave crests across the edge. Used by `wave` and by `edge: "wavy"`. Defaults: `wave` 1.5, wavy wipe 3, wavy iris 8. |
| `amplitude` | px | How far the wave swings. Defaults: `wave` 6% of the travel size, wavy wipe 5%, wavy iris 3% of the radius. |
| `centerX`, `centerY` | 0 to 1 | Centre of the `iris` circle (0 left or top, 1 right or bottom). Default 0.5. |
| `easing` | `linear`, `easeIn`, `easeOut`, `easeInOut` | Timing of the travel (`wipe`, `wave`, `slide`, `push`, `iris`). Default `linear`. |

`direction` applies to `wipe`, `wave`, `slide`, `push`, `whipPan` and `gridWipe`; `centerX`/`centerY` to `iris`, `filmBurn` and `halftoneSpiral`; `edgeColor`/`edgeColor2` to band edges, `filmBurn` (default `#ff9e3d` / `#fff1b8`) and `halftoneSpiral` (default `#38bdf8` / `#f472b6`); `waves` sets grid density (2 to 12) on `gridWipe` and spiral arms (1 to 6) on `halftoneSpiral`. Options that do not apply to a kind are ignored. `edge` styles other than `none` and all v2 overlays always draw on both the preview and the export from the same path, so they match frame for frame.

## Examples

A light-blue halftone band sweeping right to left on a wavy wipe:

```json
{ "op": "transition.set", "transition": { "id": "trn_dots", "left": "clip_a", "right": "clip_b", "kind": "wave", "frames": 24,
  "options": { "direction": "left", "edge": "halftone", "edgeColor": "#bfe6ff", "edgeColor2": "#5fb4f5", "edgeWidth": 160, "waves": 2, "easing": "easeInOut" } } }
```

A wave rising from the bottom with a bright blue rim:

```json
{ "op": "transition.set", "transition": { "id": "trn_rise", "left": "clip_a", "right": "clip_b", "kind": "wave", "frames": 20,
  "options": { "direction": "up", "edge": "glow", "edgeColor": "#3da5ff", "edgeWidth": 56 } } }
```

A straight wipe with a soft feathered edge, travelling down:

```json
{ "op": "transition.set", "transition": { "id": "trn_soft", "left": "clip_a", "right": "clip_b", "kind": "wipe", "frames": 15,
  "options": { "direction": "down", "edge": "soft", "edgeWidth": 80 } } }
```

An iris opening from the lower left with a wavy edge:

```json
{ "op": "transition.set", "transition": { "id": "trn_iris", "left": "clip_a", "right": "clip_b", "kind": "iris", "frames": 18,
  "options": { "edge": "wavy", "centerX": 0.2, "centerY": 0.8, "waves": 10, "amplitude": 24, "easing": "easeOut" } } }
```

To go back to the original look, send the same transition without `options`.
