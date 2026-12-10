import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import type { SourceLines } from './sourceLines';
import { drawLineNumbers, type GutterTarget } from './gutterLayout';

export interface KeyedTarget extends GutterTarget {
  /** Matches `cursorKey()`. With `multi`, each line's key is `key:index`. */
  key: string;
  multi?: boolean;
  /** Source lines just before `line` that also belong to this element (a code block's opening fence). */
  lead?: number;
}

/**
 * The file's line numbers, in a gutter beside the page (on the side away from the outline).
 * Each block shows the line it starts on; code blocks and table rows number every line.
 * Numbers are measured onto the rendered blocks rather than living in the document, so they
 * never interfere with editing, find or export.
 */
export class LineNumbers {
  private root = document.createElement('div');
  private page = document.getElementById('page')!;
  private visible = false;
  private raf = 0;
  /** Gutter entries by key: `pos`, or `pos:line` for code lines and table rows. */
  private entries = new Map<string, HTMLElement>();
  private activeKey: string | null = null;

  constructor(
    private editor: Editor,
    private lines: SourceLines,
  ) {
    this.root.id = 'gutter';
    this.root.setAttribute('aria-hidden', 'true');
    this.page.appendChild(this.root);

    editor.on('update', () => this.schedule());
    editor.on('selectionUpdate', () => this.updateActive());
    editor.on('focus', () => this.root.classList.add('focused'));
    editor.on('blur', () => this.root.classList.remove('focused'));

    // Re-measure when anything changes size: wrapping, images loading, frontmatter opening…
    const ro = new ResizeObserver(() => this.schedule());
    ro.observe(editor.view.dom);
    ro.observe(this.page);
    const fm = document.getElementById('frontmatter');
    if (fm) ro.observe(fm);
  }

  setVisible(v: boolean) {
    this.visible = v;
    document.body.classList.toggle('lines-open', v);
    if (v) this.render();
    else this.clear();
  }

  schedule() {
    if (!this.visible || this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  private clear() {
    this.root.textContent = '';
    this.entries.clear();
    this.activeKey = null;
  }

  private render() {
    if (!this.visible) return;
    const targets = this.targets();
    const drawn = drawLineNumbers(this.page, this.root, targets);
    const entries = new Map<string, HTMLElement>();
    targets.forEach((t, i) => drawn[i].forEach((el, j) => entries.set(t.multi ? `${t.key}:${j}` : t.key, el)));
    this.entries = entries;
    this.activeKey = null;
    this.updateActive();
  }

  /**
   * Every rendered element that gets a number, with its file line. Used for the gutter and
   * by the HTML export (whether or not the gutter is showing).
   */
  targets(): KeyedTarget[] {
    const map = this.lines.get();
    const view = this.editor.view;
    const out: KeyedTarget[] = [];

    const host = document.getElementById('frontmatter');
    const summary = host?.querySelector<HTMLElement>('summary');
    if (map.frontmatterLines && host && !host.hidden && summary) {
      out.push({ key: 'fm', el: summary, line: 1 });
      const details = host.querySelector('details');
      const ta = host.querySelector<HTMLTextAreaElement>('textarea');
      if (details?.open && ta) {
        // Number every YAML line, unless long ones wrap (then just the first)
        const yaml = ta.value.split('\n').length;
        const cs = getComputedStyle(ta);
        const lh = parseFloat(cs.lineHeight) || 20;
        const content = ta.scrollHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
        const wraps = content > yaml * lh + 1;
        out.push({ key: 'fm', multi: true, el: ta, line: 2, count: wraps ? 1 : yaml });
      }
    }

    for (const [pos, line] of map.lines) {
      const node = view.state.doc.nodeAt(pos);
      const dom = view.nodeDOM(pos);
      if (!node || !dom || dom.nodeType !== 1) continue;
      const el = dom as HTMLElement;

      if (node.type.name === 'codeBlock') {
        const pre = el.tagName === 'PRE' ? el : el.querySelector('pre') ?? el;
        const code = node.textContent.split('\n');
        if (code.length > 1 && code[code.length - 1] === '') code.pop();
        // The fence is on `line`; the code starts on the next one. Code never wraps (white-space: pre).
        out.push({ key: String(pos), multi: true, el: pre, line: line + 1, count: code.length, lead: 1 });
      } else if (node.type.name === 'table') {
        const table = el.tagName === 'TABLE' ? (el as HTMLTableElement) : el.querySelector('table');
        if (!table) continue;
        const pipe = map.pipeTables.has(pos);
        Array.from(table.rows).forEach((row, i) => {
          if (i && !pipe) return; // an HTML table: just its first line
          const cell = row.cells[0];
          const target = (cell?.firstElementChild as HTMLElement | null) ?? cell ?? row;
          // Row 0 is the header, then the `| --- |` separator line, then one line per row
          out.push({ key: `${pos}:${i}`, el: target, line: line + i + (i ? 1 : 0) });
        });
      } else {
        out.push({ key: String(pos), el, line });
      }
    }
    return out;
  }

  /** Brighten the number of the line the cursor is on. */
  private updateActive() {
    if (!this.visible) return;
    const key = this.cursorKey();
    if (key === this.activeKey) return;
    if (this.activeKey) this.entries.get(this.activeKey)?.classList.remove('active');
    this.activeKey = key;
    if (key) this.entries.get(key)?.classList.add('active');
  }

  private cursorKey(): string | null {
    const { selection } = this.editor.state;
    if (selection instanceof NodeSelection) return String(selection.from);
    const $h = selection.$head;
    for (let d = $h.depth; d > 0; d--) {
      if ($h.node(d).type.name === 'tableRow') return `${$h.before(d - 1)}:${$h.index(d - 1)}`;
    }
    if ($h.depth === 0) return null;
    const pos = $h.before();
    if ($h.parent.type.name === 'codeBlock') {
      const line = $h.parent.textBetween(0, $h.parentOffset).split('\n').length - 1;
      return `${pos}:${line}`;
    }
    return String(pos);
  }
}
