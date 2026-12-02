import { Extension } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { findLang } from './codeBlock';

/**
 * VS Code-style typing inside code blocks: Tab/⇧Tab indent, Enter keeps (and adds) indentation,
 * brackets and quotes auto-close (and can be typed over), a selection gets wrapped, Backspace
 * removes an empty pair, ⌘/ toggles comments and ⌘Enter leaves the block.
 * Nothing here applies outside code blocks.
 */

const PAIRS: Record<string, string> = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
const QUOTES = new Set(['"', "'", '`']);
const CLOSERS = new Set([')', ']', '}']);
/** A pair only auto-closes when the character after the cursor is one of these (or nothing). */
const CLOSE_BEFORE = /[\s)\]};,]/;

const LINE_COMMENT: Record<string, string> = {};
for (const id of ['c', 'cpp', 'csharp', 'java', 'javascript', 'typescript', 'go', 'rust', 'swift', 'kotlin', 'php', 'scss', 'less', 'arduino', 'objectivec']) {
  LINE_COMMENT[id] = '//';
}
for (const id of ['python', 'bash', 'shell', 'ruby', 'r', 'perl', 'yaml', 'makefile', 'graphql', 'ini']) LINE_COMMENT[id] = '#';
LINE_COMMENT.sql = LINE_COMMENT.lua = '--';
LINE_COMMENT.vbnet = "'";
LINE_COMMENT.wasm = ';;';
const BLOCK_COMMENT: Record<string, [string, string]> = {
  css: ['/*', '*/'],
  html: ['<!--', '-->'],
  xml: ['<!--', '-->'],
  markdown: ['<!--', '-->'],
};

interface Ctx {
  node: PmNode;
  /** Document position where the block's text starts. */
  start: number;
  text: string;
  /** Canonical language id; '' = plain text, 'unknown' = a language we don't know. */
  lang: string;
  /** Selection, as offsets into `text`. */
  from: number;
  to: number;
}

/** The code block the whole selection is in, or null. */
function codeContext(state: EditorState): Ctx | null {
  const { $from, $to } = state.selection;
  if ($from.parent.type.name !== 'codeBlock' || !$from.sameParent($to)) return null;
  const node = $from.parent;
  const start = $from.start();
  const language = node.attrs.language as string | null;
  const lang = language ? findLang(language)?.id ?? 'unknown' : '';
  return { node, start, text: node.textContent, lang, from: $from.pos - start, to: $to.pos - start };
}

const lineStart = (text: string, off: number) => text.lastIndexOf('\n', off - 1) + 1;
const lineEnd = (text: string, off: number) => {
  const n = text.indexOf('\n', off);
  return n === -1 ? text.length : n;
};
const leading = (s: string) => /^[ \t]*/.exec(s)![0];

/** Start offsets of the lines the selection covers (a selection ending at column 0 skips that line). */
function selectedLines(text: string, from: number, to: number): number[] {
  const end = to > from && text[to - 1] === '\n' ? to - 1 : to;
  const starts: number[] = [];
  let s = lineStart(text, from);
  for (;;) {
    starts.push(s);
    const n = text.indexOf('\n', s);
    if (n === -1 || n + 1 > end) break;
    s = n + 1;
  }
  return starts;
}

/** One level of indentation, guessed from the block like VS Code's "detect indentation". */
function indentUnit(text: string, lang: string): string {
  if (/^\t/m.test(text)) return '\t';
  let min = Infinity;
  for (const m of text.matchAll(/^( +)\S/gm)) min = Math.min(min, m[1].length);
  if (min === 2) return '  ';
  if (min !== Infinity && min % 4 === 0) return '    ';
  return lang === 'python' ? '    ' : '  ';
}

/** Quotes auto-close only in real languages (not plain text, Markdown or ones we don't know). */
const quotesOn = (lang: string) => !!lang && lang !== 'unknown' && lang !== 'markdown';

/** Keep the selection over the edited lines: an end at column 0 stays at column 0. */
function reselect(tr: Transaction, ctx: Ctx) {
  const { start, from, to, text } = ctx;
  const atLineStart = (off: number) => off === lineStart(text, off);
  const a = tr.mapping.map(start + from, atLineStart(from) && from !== to ? -1 : 1);
  const b = tr.mapping.map(start + to, atLineStart(to) && from !== to ? -1 : 1);
  tr.setSelection(TextSelection.create(tr.doc, a, b));
}

// ---------------------------------------------------------------- commands

function indent(view: EditorView, ctx: Ctx): boolean {
  const { state } = view;
  const { text, start, from, to, lang } = ctx;
  const unit = indentUnit(text, lang);
  const tr = state.tr;
  if (from === to) {
    const col = from - lineStart(text, from);
    const ins = unit === '\t' ? '\t' : ' '.repeat(unit.length - (col % unit.length));
    tr.insertText(ins, start + from);
  } else {
    // Back to front, so earlier offsets stay valid. Empty lines stay empty, like VS Code.
    for (const s of selectedLines(text, from, to).reverse()) {
      if (lineEnd(text, s) > s) tr.insertText(unit, start + s);
    }
    reselect(tr, ctx);
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}

function outdent(view: EditorView, ctx: Ctx): boolean {
  const { text, start, from, to, lang } = ctx;
  const unit = indentUnit(text, lang);
  const width = unit === '\t' ? 4 : unit.length;
  const tr = view.state.tr;
  for (const s of selectedLines(text, from, to).reverse()) {
    const ws = leading(text.slice(s, lineEnd(text, s)));
    const n = ws.startsWith('\t') ? 1 : Math.min(width, /^ */.exec(ws)![0].length);
    if (n) tr.delete(start + s, start + s + n);
  }
  if (tr.docChanged) {
    if (from !== to) reselect(tr, ctx);
    view.dispatch(tr.scrollIntoView());
  }
  return true;
}

function newline(view: EditorView, ctx: Ctx): boolean {
  const { text, start, from, to, lang } = ctx;
  // Leave CodeBlock's "Enter on two empty lines at the end exits the block" alone
  if (from === to && to === text.length && text.endsWith('\n\n')) return false;

  const ls = lineStart(text, from);
  const before = text.slice(ls, from);
  const ws = leading(before);
  const last = before.trimEnd().slice(-1);
  const unit = indentUnit(text, lang);
  const opens = last !== '' && '{[('.includes(last);
  const extra = opens || (lang === 'python' && last === ':') ? unit : '';

  // A line that's only indentation is left empty (VS Code trims whitespace it put there)
  const replaceFrom = before.trim() === '' && from === to ? ls : from;
  let ins = '\n' + ws + extra;
  const caret = replaceFrom + ins.length;
  if (opens && text[to] === PAIRS[last]) ins += '\n' + ws; // {|} → closer on its own line

  const tr = view.state.tr.insertText(ins, start + replaceFrom, start + to);
  tr.setSelection(TextSelection.create(tr.doc, start + caret));
  view.dispatch(tr.scrollIntoView());
  return true;
}

function deletePair(view: EditorView, ctx: Ctx): boolean {
  const { text, start, from, to, lang } = ctx;
  if (from !== to || from === 0) return false;
  const prev = text[from - 1];
  const closer = PAIRS[prev];
  if (!closer || closer !== text[from] || (QUOTES.has(prev) && !quotesOn(lang))) return false;
  view.dispatch(view.state.tr.delete(start + from - 1, start + from + 1));
  return true;
}

function toggleComment(view: EditorView, ctx: Ctx): boolean {
  const { text, start, from, to, lang } = ctx;
  const line = LINE_COMMENT[lang];
  const block = BLOCK_COMMENT[lang];
  if (!line && !block) return true; // JSON, Diff, plain text…: nothing to do, but don't let it fall through
  const covered = selectedLines(text, from, to).map((s) => ({ s, body: text.slice(s, lineEnd(text, s)) }));
  const lines = covered.filter((l) => l.body.trim() !== '');

  const tr = view.state.tr;
  if (!lines.length) {
    // Only empty (or indentation-only) lines: start a comment after the indentation, like VS Code
    const opener = (line ?? block[0]) + ' ';
    const closer = line ? '' : ' ' + block[1];
    let caret = 0;
    for (const l of [...covered].reverse()) {
      const at = start + l.s + l.body.length;
      tr.insertText(opener + closer, at);
      caret = at + opener.length; // ends up on the first line, which nothing before it shifted
    }
    if (from === to) tr.setSelection(TextSelection.create(tr.doc, caret));
    else reselect(tr, ctx);
    view.dispatch(tr);
    return true;
  }

  if (line) {
    const commented = lines.every((l) => l.body.trimStart().startsWith(line));
    const col = Math.min(...lines.map((l) => leading(l.body).length));
    for (const l of [...lines].reverse()) {
      if (commented) {
        const at = l.s + leading(l.body).length;
        const n = line.length + (text[at + line.length] === ' ' ? 1 : 0);
        tr.delete(start + at, start + at + n);
      } else {
        tr.insertText(line + ' ', start + l.s + col);
      }
    }
  } else {
    const [open, close] = block;
    const commented = lines.every((l) => l.body.trim().startsWith(open) && l.body.trimEnd().endsWith(close));
    for (const l of [...lines].reverse()) {
      const ind = leading(l.body).length;
      const end = l.s + l.body.trimEnd().length;
      if (commented) {
        const closeAt = end - close.length - (text[end - close.length - 1] === ' ' ? 1 : 0);
        tr.delete(start + closeAt, start + end);
        const at = l.s + ind;
        tr.delete(start + at, start + at + open.length + (text[at + open.length] === ' ' ? 1 : 0));
      } else {
        tr.insertText(' ' + close, start + end);
        tr.insertText(open + ' ', start + l.s + ind);
      }
    }
  }
  // insertText collapses a range selection; keep the lines selected so ⌘/ can toggle back
  if (from !== to) reselect(tr, ctx);
  view.dispatch(tr);
  return true;
}

// ---------------------------------------------------------------- auto-closing

interface Pair {
  /** Position just before the opening character. */
  open: number;
  /** Position just before the auto-inserted closing character. */
  close: number;
}

const autoCloseKey = new PluginKey<Pair[]>('codeAutoClose');

/** Typed characters: auto-close pairs, type over closers we inserted, wrap selections. */
function handleChar(view: EditorView, from: number, to: number, ch: string): boolean {
  const { state } = view;
  const ctx = codeContext(state);
  if (!ctx || state.selection.from !== from || state.selection.to !== to) return false;
  const isQuote = QUOTES.has(ch);
  if (isQuote && !quotesOn(ctx.lang)) return false;
  const f = from - ctx.start;
  const next = ctx.text[f] ?? '';

  // Type over a closer we put there
  if (from === to && next === ch && (CLOSERS.has(ch) || isQuote)) {
    const pairs = autoCloseKey.getState(state) ?? [];
    if (pairs.some((p) => p.close === from)) {
      view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, from + 1)));
      return true;
    }
  }

  const closer = PAIRS[ch];
  if (!closer) return false;

  // Wrap the selection
  if (from !== to) {
    const tr = state.tr.insertText(closer, to).insertText(ch, from);
    tr.setSelection(TextSelection.create(tr.doc, from + 1, to + 1));
    view.dispatch(tr);
    return true;
  }

  const prev = ctx.text[f - 1] ?? '';
  if (next && !CLOSE_BEFORE.test(next)) return false;
  if (isQuote && (/\w/.test(prev) || prev === ch)) return false; // don't, or a third quote
  const tr = state.tr.insertText(ch + closer, from);
  tr.setSelection(TextSelection.create(tr.doc, from + 1));
  tr.setMeta(autoCloseKey, { open: from, close: from + 1 } satisfies Pair);
  view.dispatch(tr);
  return true;
}

const autoClosePlugin = () =>
  new Plugin<Pair[]>({
    key: autoCloseKey,
    state: {
      init: () => [],
      apply(tr, pairs, _old, state) {
        let next = pairs;
        if (tr.docChanged) {
          next = next.flatMap((p) => {
            const o = tr.mapping.mapResult(p.open, 1);
            const c = tr.mapping.mapResult(p.close, 1);
            return o.deleted || c.deleted ? [] : [{ open: o.pos, close: c.pos }];
          });
        }
        const added = tr.getMeta(autoCloseKey) as Pair | undefined;
        if (added) next = [...next, added];
        // Only while the cursor stays inside the pair, on its line
        const sel = state.selection;
        if (!sel.empty) return next.length ? [] : next;
        const c = sel.from;
        const kept = next.filter((p) => p.open < c && c <= p.close && !state.doc.textBetween(c, p.close).includes('\n'));
        return kept.length === pairs.length && kept.every((p, i) => p === pairs[i]) ? pairs : kept;
      },
    },
    props: {
      handleTextInput: (view, from, to, text) => text.length === 1 && handleChar(view, from, to, text),
    },
  });

// ---------------------------------------------------------------- extension

export const CodeEditing = Extension.create({
  name: 'codeEditing',
  // Ahead of NotionKeys and CodeBlock's own keys
  priority: 200,

  addKeyboardShortcuts() {
    const inCode = (fn: (view: EditorView, ctx: Ctx) => boolean) => () => {
      const ctx = codeContext(this.editor.state);
      return ctx ? fn(this.editor.view, ctx) : false;
    };
    return {
      Tab: inCode(indent),
      'Shift-Tab': inCode(outdent),
      Enter: inCode(newline),
      Backspace: inCode(deletePair),
      'Mod-/': inCode(toggleComment),
      'Mod-Enter': inCode(() => this.editor.commands.exitCode()),
    };
  },

  addProseMirrorPlugins() {
    return [autoClosePlugin()];
  },
});
