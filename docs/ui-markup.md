# UI markup for the `uiPanel` template

`uiPanel` draws app-style interface (chat, menus, dialogs, call bars, side panels, documents) from one text field,
`content`. One line is one row. The field holds up to 512 characters and 60 rows. Unknown syntax is shown as plain
text and never throws. A literal `\n` in a single-line value is treated as a line break.

## Rows

| Markup | Row |
| --- | --- |
| `# Title` / `## Subheading` | Heading (large / medium, bold) |
| `plain text` | Text row |
| *(empty line)* | Small spacer |
| `@avatar:2 **Name** ~11:42 AM~ \| Message text` | Message: avatar circle in palette colour 2 (1-8, wraps) with the first letter of the name, header before the `\|`, body after it. Without `\|` the whole text is the body. |
| `@img:<assetId> **Name** \| Text` | Message with an image avatar (project image asset id) |
| `[ ] Task` / `[x] Done task` | Checkbox row |
| `- item` | List row (bullet) |
| `> Menu item` | Menu row |
| `>> Highlighted menu item` | Menu row drawn in the accent colour |
| `--- New` | Divider with a coloured label (`---` alone is a plain line) |
| `[card :canvas: **Sprint notes** ~Last viewed today~]` | Attachment card: icon, bold title, muted subtitle |
| `(Cancel) (*Start*) (!Leave!)` | Buttons on one row, pushed right. `*...*` primary (accent), `!...!` danger, plain is outlined |
| `{minus plus \| pencil expand close}` | Icon toolbar (`\|` is a separator). Every word must be an icon name |
| `[[Pill: Off v]]` | Pill badge; a trailing ` v` adds a chevron |

A row made only of buttons, toolbars and pills may mix them: `{mic video screen} [[Call: On v]] (!Leave!)`.
They may also follow text on the same row; the text stays on the left and the group is pushed right:
`Everyone ready? (Cancel) (*Start*)`, `**Title** {minus plus}`. Only a trailing run of valid groups counts: `Meet (at noon) then go` stays plain text.

## Inline

- `**bold**`, `~muted text~` (can nest: `**~both~**`)
- `:iconName:` inline icon, any name of the `icon` template: hash, chevronDown, chevronRight, close, minus, plus,
  pencil, expand, headphones, mic, micOff, video, screen, hand, smile, more, list, search, star, heart, check,
  checkSquare, square, doc, canvas, thread, bell, send, user, users, record. Unknown names stay as typed.
- `@img:<assetId>` and `@avatar:<n>` work anywhere in a row, several per row, and draw an avatar circle inline (call tiles:
  `@img:<id> **Mae**   @img:<id> **Ravi**`). With a single token at the start of a row followed by text it is a message row (see above).
  An id that is not a project image shows a grey placeholder circle. An internal id (`ast_...`) is never printed as text.
- `@Mention` becomes a chip in the accent colour (not inside words, so `ann@example.com` stays plain).

## Size

Sizes are in frame pixels at 1920x1080: the defaults (`width` 1100, `fontSize` 30 (30-40 is right for panel text), `padding` 32, `radius` 24) look right on a
full HD frame with no edits. Use `scale` (0.25-4, default 1) to zoom the whole panel around its centre (chrome, text, icons,
avatars, radius, shadow) instead of retuning every size. The `icon` template defaults to `size` 64.

## Animation fields

- `enter`: `none | rise | pop | fade`; `rise` comes up from below with overshoot. `enterStart`, `enterFrames`.
- `revealStagger`: frames between rows appearing one by one (0 = all together).
- `highlightRow` (1 = first line) with `highlightAt`: that row turns accent-coloured at that frame, like a hovered menu item.
- Chrome: `chrome` = `none | window` (traffic lights and title bar showing `title`) `| header` (bold `title` row with a close x).

## Examples

Channel header with messages (a `---` line separates the header):

```
:hash: **launch-plans** ~48 members~
---
@avatar:2 **Maya** ~11:42 AM~ | Draft is ready, @Sam can you review?
@avatar:5 **Sam** ~11:44 AM~ | On it :check:
```

Dropdown menu with a hovered item (`width` 520, `fontSize` 32, `highlightRow` 3, `highlightAt` 40):

```
> :pencil: Rename channel
> :users: Invite people
> :star: Add to favourites
> :bell: Mute notifications
---
> :close: Leave channel
```

Confirm dialog (`chrome` header, `title` "Leave channel?"):

```
You will stop getting messages from this channel. You can rejoin at any time.

(Cancel) (!Leave!)
```

Call footer bar (`width` 1300, `radius` 60, `fontSize` 32, dark `background` `#1f2430`, light `textColor`):

```
{mic video screen smile | hand} [[Call: On v]] (!Leave!)
```

Thread panel with a card (`chrome` header, `title` "Thread"):

```
@avatar:3 **Priya** ~9:03 AM~ | Notes from the sync are in the doc.
--- New
@avatar:6 **Leo** ~9:10 AM~ | Thanks, adding my part now.
[card :canvas: **Sprint notes** ~Last viewed today~]
```

Notes document (`chrome` window, `title` "Notes"):

```
# Sprint notes
:star: **Summary**
Ship the new onboarding flow, ping @Maya for copy.
[x] Write the announcement
[ ] Record the demo
- Collect feedback from the beta group
```

Use the `icon` template for a stand-alone icon (optionally on a circle or rounded background, with a pop-in).
