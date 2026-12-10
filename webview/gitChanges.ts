import type { Editor } from '@tiptap/core';
import { diffLines } from 'diff';
import type { LineNumbers } from './lineNumbers';

type Status = 'added' | 'modified';

/** A rendered piece of the page and the first file line it owns (it owns every line up to the next slot's). */
interface Slot {
  line: number;
  top: number;
  bottom: number;
}

const nl = (t: string) => t.replace(/\r\n/g, '\n');
const blank = (s: string | undefined) => !s || !/\S/.test(s);

/**
 * VS Code-style git change markers: a green (added) or blue (modified) bar beside each changed
 * block, and a red wedge where something was deleted. Compares the file's current text with the
 * version git has staged (the index), as VS Code's own editor gutter does. Drawn just inside the
 * line-number gutter, measured onto the rendered blocks like the line numbers are.
 */
export class GitChanges {
  private root = document.createElement('div');
  private page = document.getElementById('page')!;
  private visible = false;
  /** The index's version of the file, or null when there's nothing to compare with. */
  private base: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    editor: Editor,
    private lineNumbers: LineNumbers,
    /** The file's current text, including edits not yet sent to VS Code. */
    private current: () => string,
  ) {
    this.root.id = 'changes';
    this.root.setAttribute('aria-hidden', 'true');
    this.page.appendChild(this.root);

    editor.on('update', () => this.schedule());
    const ro = new ResizeObserver(() => this.schedule());
    ro.observe(editor.view.dom);
    ro.observe(this.page);
    const fm = document.getElementById('frontmatter');
    if (fm) ro.observe(fm);
  }

  setVisible(v: boolean) {
    this.visible = v;
    document.body.classList.toggle('changes-open', v);
    this.schedule();
  }

  setBase(text: string | null) {
    this.base = text === null ? null : nl(text);
    this.schedule();
  }

  schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      requestAnimationFrame(() => this.render());
    }, 60);
  }

  private render() {
    // A diff already shows every change, and its sides aren't compared with git
    if (!this.visible || this.base === null || document.body.classList.contains('diff-mode')) {
      this.root.textContent = '';
      return;
    }
    const cur = nl(this.current());
    const slots = this.slots();
    const frag = document.createDocumentFragment();
    if (cur !== this.base && slots.length) {
      const { status, deletions } = this.changes(this.base, cur, slots);

      // One bar per run of neighbouring blocks with the same status, like VS Code's continuous bars
      for (let k = 0; k < slots.length; k++) {
        const s = status.get(k);
        if (!s) continue;
        let end = k;
        while (status.get(end + 1) === s) end++;
        const bar = document.createElement('div');
        bar.className = `chg chg-${s}`;
        bar.style.top = `${slots[k].top}px`;
        bar.style.height = `${Math.max(slots[end].bottom - slots[k].top, 4)}px`;
        frag.appendChild(bar);
        k = end;
      }

      for (const k of deletions) {
        let y: number;
        if (k >= slots.length) y = slots[slots.length - 1].bottom + 3;
        else if (k === 0) y = slots[0].top - 3;
        else {
          const prev = slots[k - 1].bottom;
          const next = slots[k].top;
          y = prev <= next ? (prev + next) / 2 : next;
        }
        const del = document.createElement('div');
        del.className = 'chg chg-deleted';
        del.style.top = `${y}px`;
        frag.appendChild(del);
      }
    }
    this.root.textContent = '';
    this.root.appendChild(frag);
  }

  /** Every numbered element on the page, as page-relative boxes in file-line order. */
  private slots(): Slot[] {
    const origin = this.page.getBoundingClientRect().top;
    const out: Slot[] = [];
    for (const t of this.lineNumbers.targets()) {
      // A table row's number is on its first cell's text; the marker spans the whole row
      const box = t.el.closest('tr') ?? t.el;
      const r = box.getBoundingClientRect();
      if (!r.height && !r.width) continue;
      const count = t.count ?? 1;
      const lead = t.lead ?? 0;
      if (count > 1) {
        // Code / open frontmatter: one line-height per file line
        const cs = getComputedStyle(t.el);
        const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 16) * 1.2;
        const top = r.top + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.paddingTop) || 0) - origin;
        for (let i = 0; i < count; i++) {
          out.push({ line: t.line + i - (i ? 0 : lead), top: top + i * lh, bottom: top + (i + 1) * lh });
        }
      } else {
        let top = r.top - origin;
        let bottom = r.bottom - origin;
        if (bottom - top < 12) {
          // A rule: give it a visible marker centred on it
          const mid = (top + bottom) / 2;
          top = mid - 6;
          bottom = mid + 6;
        }
        out.push({ line: t.line - lead, top, bottom });
      }
    }
    return out.sort((a, b) => a.line - b.line || a.top - b.top);
  }

  /**
   * Line diff of the index's text against the current text, attributed to the slots that own
   * the changed lines. Blank lines aren't drawn in the editor, so changes to them only count
   * when nothing else in the hunk does.
   */
  private changes(base: string, cur: string, slots: Slot[]): { status: Map<number, Status>; deletions: Set<number> } {
    const lines = cur.split('\n');
    const status = new Map<number, Status>();
    const deletions = new Set<number>();

    const starts = new Map<number, number>();
    slots.forEach((s, k) => {
      if (!starts.has(s.line)) starts.set(s.line, k);
    });
    /** Index of the slot owning a (1-based) line, or -1 before the first. */
    const owner = (line: number) => {
      let lo = 0;
      let hi = slots.length - 1;
      let found = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (slots[mid].line <= line) {
          found = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      return found;
    };
    const mark = (k: number, s: Status) => {
      if (k < 0) return;
      if (status.get(k) !== 'modified') status.set(k, s);
    };

    /** Something was removed just before (1-based) `line`. */
    const deletedBefore = (line: number, removed: string) => {
      if (starts.has(line)) {
        deletions.add(starts.get(line)!);
        return;
      }
      // Removed right after a line of the same block (no blank line between): that block changed
      if (line > 1 && !blank(lines[line - 2]) && !blank(removed.split('\n')[0])) {
        const k = owner(line - 1);
        if (k >= 0) {
          mark(k, 'modified');
          return;
        }
      }
      let b = line;
      while (b <= lines.length && blank(lines[b - 1]) && !starts.has(b)) b++;
      if (starts.has(b)) deletions.add(starts.get(b)!);
      else if (b > lines.length) deletions.add(slots.length);
      else mark(owner(b), 'modified');
    };

    const parts = diffLines(base, cur);
    let line = 1; // next line of `cur`
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p.added && !p.removed) {
        line += p.count ?? 0;
        continue;
      }
      let removed = '';
      let added = 0;
      while (i < parts.length && (parts[i].added || parts[i].removed)) {
        if (parts[i].added) added += parts[i].count ?? 0;
        else removed += parts[i].value;
        i++;
      }
      i--;

      const changed: number[] = [];
      for (let l = line; l < line + added; l++) if (!blank(lines[l - 1])) changed.push(l);
      const hadContent = !blank(removed);
      if (changed.length) {
        const kind: Status = hadContent ? 'modified' : 'added';
        for (const l of changed) mark(owner(l), kind);
      } else if (hadContent) {
        deletedBefore(line, removed);
      }
      line += added;
    }
    return { status, deletions };
  }
}
