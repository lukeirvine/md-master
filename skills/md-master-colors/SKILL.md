---
name: md-master-colors
description: Write text colors and highlights into Markdown (.md/.markdown) files using the hidden-comment syntax the MD Master VS Code extension renders (`<!--mm:red-->text<!--/mm-->`, `<!--mm:bg-yellow-->text<!--/mm-->`). Use when the user asks to color, highlight, or color-code text in a Markdown file, wants Notion-style colored notes/docs, or when editing a .md file that already contains `<!--mm:` comments.
---

# MD Master text colors and highlights

The user's MD Master extension (a Notion-style WYSIWYG editor for `.md` files) stores text color and
background highlight as HTML comments wrapped around the text. Other renderers (GitHub, previews)
hide the comments, so the file still reads as plain Markdown.

## Syntax

```markdown
Some <!--mm:red-->red text<!--/mm--> and a <!--mm:bg-yellow-->highlight<!--/mm-->.
Both at once: <!--mm:blue bg-gray-->blue on gray<!--/mm-->.
```

- Open: `<!--mm:SPEC-->`. SPEC is space-separated words: one text color (`red`) and/or one
  background (`bg-red`). No spaces inside the comment delimiters apart from between words.
- Close: `<!--/mm-->`. Every opener needs exactly one closer.
- Colors (the only valid names; anything else is silently ignored):
  `gray`, `brown`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink`, `red`.
  They are Notion's palette and adapt to light and dark themes.

## Rules

1. **Open and close inside one block.** A pair must sit in the same paragraph, heading, list item,
   table cell, or blockquote line. It never carries across a blank line or into the next list item.
   To color several list items, wrap each item's text separately:
   ```markdown
   - <!--mm:green-->Done: migrate schema<!--/mm-->
   - <!--mm:green-->Done: backfill column<!--/mm-->
   ```
2. **Code can't be colored.** Inside `` `inline code` `` and fenced code blocks the comments are
   literal text. Wrapping a code span from outside does nothing to the code span, though the
   surrounding plain text still gets colored.
3. **Inline Markdown works on both sides.** Either order is fine:
   `**<!--mm:red-->bold red<!--/mm-->**` or `<!--mm:red-->**bold red** and plain red<!--/mm-->`.
   The same goes for links, italics, and strikethrough.
4. **Nesting inherits.** An inner pair overrides only what it sets:
   `<!--mm:bg-yellow-->all highlighted, <!--mm:red-->this part also red<!--/mm--><!--/mm-->`.
5. **Headings** work: `## <!--mm:blue-->Section title<!--/mm-->`.
6. **Don't use HTML `<span style>` or `<mark>`.** The extension doesn't turn them into colors.
   It keeps them as raw HTML blocks.

## Style guidance

- Use color sparingly for meaning (status, warnings, key terms), not for decoration. A light
  `bg-*` highlight reads better than colored text for long phrases.
- Suggested conventions, unless the user's file already uses its own:
  `red`: risk/blocker. `orange`: warning/attention. `green`: done/OK. `blue`: note/info.
  `gray`: de-emphasised/aside. `bg-yellow`: key point.
- When a file already contains `<!--mm:` comments, follow its existing color meanings.

## Caveats to keep in mind

- On GitHub, a paragraph that *starts* with a color comment renders without its inline formatting
  (bold, links, etc.), because the line begins with an HTML comment. If the file will also be read on
  GitHub, start the line with a word before the comment, or accept plain text there.
- When the user edits the file in MD Master, the extension may rewrite a combined spec
  (`<!--mm:blue bg-gray-->`) as two nested pairs. Both forms mean the same.
- To strip all coloring, remove every `<!--mm:...-->` and `<!--/mm-->` and leave the text they wrapped.
  Don't touch the ones inside code spans or fences.

## Check before finishing

Count the openers and closers per block. They must match:

```sh
grep -o '<!--mm:[^>]*-->' FILE | wc -l; grep -o '<!--/mm-->' FILE | wc -l
```

Look for typo'd color names. The list must not contain anything outside the nine colors above:

```sh
grep -o '<!--mm:[^>]*-->' FILE | sed 's/<!--mm:\(.*\)-->/\1/' | tr ' ' '\n' | sed 's/^bg-//' | sort -u
```
