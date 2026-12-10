# MD Master

A Notion-style editor for Markdown files in VS Code. You never see markdown syntax.

## Use it

- Open any `.md` file. It opens in MD Master.
- Highlight text to get the formatting toolbar (turn into, link, bold, italic, strike, code, color).
- Type `/` on a new line for the block menu.
- Hover a block for the `+` (add block below) and `⋮⋮` (drag to move) handles.
- Code blocks get syntax coloring. Hover one and click the language label in its top-left corner to pick a
  language (or type ` ```ts ` to start one). The language is saved after the fence, as usual. Blocks with no
  language, or one MD Master can't color, stay plain. Typing in one works like VS Code: Enter keeps the
  indentation, and brackets and quotes close themselves (type the closer to step over it).
- Click the list icon in the editor title bar (or ⌃⌘O) for an **outline** of every heading. Click one to jump
  there. The heading you're reading is highlighted. Toggling it only affects that tab; newly opened files start
  the way you last left it.
- Click the numbered-list icon (or ⌃⌘L) to show the file's **line numbers** beside each block, on the side
  opposite the outline. Code blocks and table rows get a number per line, and the outline shows each
  heading's line too. Like the outline, it's per tab and remembers your last choice.
- **Git change markers** sit just inside the line numbers, like VS Code's editor gutter: green for added
  blocks, blue for changed ones, a red wedge where something was deleted. They compare against the staged
  version of the file, as VS Code does, and update as you type. Toggle them with the source-control icon (or ⌃⌘G);
  per tab, remembering your last choice. Not shown in diffs (which already highlight everything) or exports.
- Need the raw file? Click the `<>` icon in the editor title bar (or ⌃⌘E), or right-click the file →
  **Open as Raw Markdown**. Your cursor lands in the same spot in the raw text.
- Back from raw: click the pencil icon in the title bar of any `.md` text editor.
- ⌘+click a link to open it. Links to other files open them in VS Code, and `#heading` links jump within the page.

## Diffs

Opening a changed `.md` file from Source Control (or Timeline, or "Compare with…") shows a
side-by-side rich diff: removed content in red on the left, added content in green on the right,
using your theme's diff colours. Scrolling is synced, ↑/↓ in the top bar jump between changes.
The historical side is read-only; if both sides are real files, both stay editable.
The outline shows once, on the far right, listing the new version's headings.
Line numbers sit on the left of each side, showing that version's own lines.

This uses VS Code's proposed `customEditorDiffs` API, enabled via `~/.vscode/argv.json`:

```json
"enable-proposed-api": ["local.md-master"]
```

(Requires a full VS Code restart.) Without it, git diffs still get highlighted via a fallback,
but "Compare with…" between two files won't.

## Export

Click the export icon in the editor title bar.

- **HTML**: a self-contained page that looks like the editor. Pick the theme, whether to include the
  outline and line numbers (both start checked if they're showing), and (if the file has any) whether to
  keep text colors and highlights.
- **Raw Markdown**: a copy of the file with the color/highlight comments stripped out.

## Shortcuts

| Action | Keys |
| --- | --- |
| Bold / italic / strike / code | ⌘B / ⌘I / ⌘⇧S / ⌘E |
| Link | ⌘K |
| Re-apply last text color / highlight | ⌘⇧H |
| Heading 1/2/3, Text | ⌘⌥1 / ⌘⌥2 / ⌘⌥3 / ⌘⌥0 |
| Bulleted / numbered / to-do list | ⌘⇧8 / ⌘⇧7 / ⌘⇧9 |
| Toggle to-do checkbox | ⌘Enter |
| Open link | ⌘+click |
| Indent / outdent list item | Tab / ⇧Tab |
| Turn heading / code block back into text | Backspace at its start |
| Code block: indent / outdent line(s) | Tab / ⇧Tab |
| Code block: toggle comment on line(s) | ⌘/ |
| Code block: exit to a new paragraph below | ⌘Enter (or Enter three times at the end) |
| Toggle outline sidebar | ⌃⌘O (Ctrl+Alt+O on Windows/Linux) |
| Toggle line numbers | ⌃⌘L (Ctrl+Alt+L on Windows/Linux) |
| Toggle git change markers | ⌃⌘G (Ctrl+Alt+G on Windows/Linux) |
| Open as raw markdown | ⌃⌘E (Ctrl+Alt+E on Windows/Linux) |
| @-mention the file (or selected lines) in Claude Code | ⌥K (Alt+K on Windows/Linux) |

Markdown shortcuts work as you type: `# `, `## `, `- `, `1. `, `[] `, `> `, ` ``` `, `---`, `**bold**`, `*italic*`, `` `code` ``.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `mdMaster.maxWidth` | `760` | Width (px) of the writing column. |
| `mdMaster.fontFamily` | (system sans) | Font for the editor. |
| `mdMaster.fontSize` | `16` | Base font size (px). |

Bold text and links take their colours from your theme (the Explorer's "modified file" colour and the
link colour), so they match the rest of VS Code.

## How it treats your files

- The file is only rewritten after you change something. Opening a file never modifies it.
- Front matter (`---` YAML at the top) is kept and editable under **Properties**.
- Raw HTML and `<!-- comments -->` are kept as-is (shown as grey blocks).
- Text colors and highlights are stored as hidden HTML comments around the text, which other
  markdown renderers don't show: `<!--mm:red-->red<!--/mm-->`, `<!--mm:bg-yellow-->highlighted<!--/mm-->`.
  On GitHub, a paragraph that *starts* with colored text renders without its inline formatting
  (bold, links) because the line begins with a comment.
- Pasted or dropped images are saved to `./assets/` next to the file.
- On first edit, the file's markdown style gets normalized (e.g. `*` bullets become `-`).
- Files you can't write to (e.g. an old git revision) open read-only.

## Claude Code skill

[skills/md-master-colors](skills/md-master-colors/SKILL.md) teaches Claude Code the color and highlight
syntax above, so it can write colored text into your markdown files. To install it for all your
projects:

```sh
mkdir -p ~/.claude/skills && cp -r skills/md-master-colors ~/.claude/skills/
```

Claude then uses it on its own when you ask it to color or highlight text in a `.md` file, or you can
run `/md-master-colors`. To install it for one project only, copy it into that project's
`.claude/skills/` instead.

## Develop

```sh
npm install
npm run build        # or: npm run watch
npm run install-ext  # package + install into VS Code
```

Then run **Developer: Reload Window** in VS Code.
