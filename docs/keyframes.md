# Keyframes

Every clip can animate over time with keyframes. A key is `{ at, value, ease }`. `at` is a **source frame** (the same
clock as `clip.in`), so keys survive split, trim and duplicate. Between two keys the value uses the left key's `ease`;
outside the keyed range the end values hold.

## Channels

`key.set` and `key.remove` take a `channel`:

- Transform channels: `x`, `y`, `scale`, `rotate`, `rotateX`, `rotateY`, `opacity`, `volume`.
- `prop:<fieldName>`: any **number** field of a motion clip's component (builtin, template or generated), for example
  `prop:amplitude` on a waveform, `prop:fontSize` on a text template or `prop:reveal` on a halftone.

## Rules for `prop:` channels

- The clip must be a motion clip and the component must have a `number` field with that name. Otherwise the batch is
  rejected with a message that names the clip, the field and the number fields that exist.
- Key values must be within the field's `min` and `max` (rejected with `OUT_OF_RANGE`). Rendering clamps as well.
- A keyed field replaces the stored prop at render time. Unkeyed fields use the stored prop. Generated scenes receive
  the keyed values in `props`. Preview and export use the same code, so they match frame for frame.
- Editing a keyed field in the inspector at the playhead sets a key (one undoable command). Removing every key
  returns the field to its stored value.

## Examples

Animate a waveform's amplitude 0 -> 1 -> 0 over a 90-frame clip with `edit_propose`:

```json
[
  { "op": "key.set", "id": "clip_wave", "channel": "prop:amplitude", "key": { "at": 0, "value": 0, "ease": "easeInOut" } },
  { "op": "key.set", "id": "clip_wave", "channel": "prop:amplitude", "key": { "at": 45, "value": 1, "ease": "easeInOut" } },
  { "op": "key.set", "id": "clip_wave", "channel": "prop:amplitude", "key": { "at": 89, "value": 0, "ease": "linear" } }
]
```

Remove a key:

```json
{ "op": "key.remove", "id": "clip_wave", "channel": "prop:amplitude", "at": 45 }
```

Keys use source frames. If a clip starts at `in: 30`, its first visible frame is key `at: 30`.

## 3D flip

Both axes use degrees, default to zero and share a fixed 3200 px perspective. Back faces are hidden.
For two adjacent clips with zero source offsets, key a 21-frame waveform's `rotateY` from 0 at frame 0
to 90 at frame 20. Start the poster at timeline frame 21 and key its `rotateY` from -90 at source frame 0
to 0 at source frame 20. Use `rotateX` for a vertical turn.

For an automatic horizontal turn, overlap the clips by 25 frames and include this command in the same
batch. Omit the manual rotation keys because the transition also rotates each layer.

```json
{"op":"transition.set","transition":{"id":"trn_flip","left":"clip_wave","right":"clip_poster","frames":25,"kind":"flip"}}
```
