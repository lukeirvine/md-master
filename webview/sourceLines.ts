import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { diffLines } from 'diff';

/** Where each block of the document sits in the file. All line numbers are 1-based. */
export interface LineMap {
  /** Doc position before a block -> the file line it starts on. Blocks with no source (empty paragraphs) are absent. */
  lines: Map<number, number>;
  /** Tables written as `| a | b |` rows (one row per line). Others are raw HTML. */
  pipeTables: Set<number>;
  /** Lines the frontmatter takes up, including the blank lines after it (0 when there is none). */
  frontmatterLines: number;
}

export interface LineSource {
  frontmatter: string;
  /** The file's text, or null when it is exactly our serialization (after any edit made here). */
  actual: string | null;
}

const EMPTY: LineMap = { lines: new Map(), pipeTables: new Set(), frontmatterLines: 0 };

const nl = (t: string) => t.replace(/\r\n/g, '\n');

function tracked(node: PMNode): boolean {
  return node.isTextblock || (node.isBlock && node.isAtom) || node.type.name === 'table';
}

/**
 * Serialize `doc` the way the file is written, noting the offset where each block's
 * output starts. Every node serializer is wrapped to mark its node as "about to write";
 * the state's `write()` (which every serializer goes through first, and which flushes the
 * blank lines and `> ` / list delimiters before the content) records the offset for it.
 */
function serializeWithOffsets(editor: Editor, doc: PMNode): { text: string; offsets: Map<PMNode, number[]> } {
  const serializer = (editor.storage as any).markdown.serializer;
  const pending: PMNode[] = [];
  const offsets = new Map<PMNode, number[]>();
  const patched = new WeakSet<object>();

  const patch = (state: any) => {
    if (patched.has(state)) return;
    patched.add(state);
    const write = state.write;
    state.write = function (this: any, content?: string) {
      write.call(this);
      if (pending.length) {
        for (const n of pending) {
          let q = offsets.get(n);
          if (!q) offsets.set(n, (q = []));
          q.push(this.out.length);
        }
        pending.length = 0;
      }
      if (content) this.out += content;
    };
  };

  const nodes: Record<string, any> = {};
  for (const [name, fn] of Object.entries<any>(serializer.nodes)) {
    nodes[name] = fn
      ? (state: any, node: PMNode, parent: PMNode, index: number) => {
          patch(state);
          const mine = tracked(node);
          if (mine) pending.push(node);
          fn(state, node, parent, index);
          // Wrote nothing (an empty paragraph has no line in the file)
          if (mine) {
            const i = pending.indexOf(node);
            if (i !== -1) pending.splice(i, 1);
          }
        }
      : fn;
  }
  const tracker = Object.create(serializer, { nodes: { value: nodes } });
  return { text: tracker.serialize(doc) as string, offsets };
}

/** For every line of `from`, the matching line of `to` (two versions of similar text). 0-based. */
function lineMapping(from: string, to: string): Int32Array {
  const count = from.split('\n').length;
  const map = new Int32Array(count + 1);
  const parts = diffLines(from, to);
  let a = 0;
  let b = 0;
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k];
    if (!p.added && !p.removed) {
      for (let c = 0; c < (p.count ?? 0); c++) map[a++] = b++;
      continue;
    }
    // A run of changed lines: spread the removed ones over the added ones
    let removed = 0;
    let added = 0;
    while (k < parts.length && (parts[k].added || parts[k].removed)) {
      if (parts[k].added) added += parts[k].count ?? 0;
      else removed += parts[k].count ?? 0;
      k++;
    }
    k--;
    for (let c = 0; c < removed; c++) map[a++] = b + Math.min(c, Math.max(added - 1, 0));
    b += added;
  }
  while (a < map.length) map[a++] = b;
  return map;
}

/** Maps document blocks to file line numbers. Cached until the document or file text changes. */
export class SourceLines {
  private doc: PMNode | null = null;
  private fm = '';
  private actual: string | null = null;
  private cached: LineMap = EMPTY;

  constructor(
    private editor: Editor,
    private source: () => LineSource,
  ) {}

  get(): LineMap {
    const doc = this.editor.state.doc;
    const { frontmatter, actual } = this.source();
    const fm = nl(frontmatter);
    const real = actual === null ? null : nl(actual);
    if (doc === this.doc && fm === this.fm && real === this.actual) return this.cached;
    this.doc = doc;
    this.fm = fm;
    this.actual = real;
    try {
      this.cached = this.compute(doc, fm, real);
    } catch (err) {
      console.error('MD Master: could not map line numbers', err);
      this.cached = EMPTY;
    }
    return this.cached;
  }

  private compute(doc: PMNode, fm: string, actual: string | null): LineMap {
    const { text, offsets } = serializeWithOffsets(this.editor, doc);
    const fmLines = fm ? fm.split('\n').length - 1 : 0;

    const starts: { pos: number; offset: number }[] = [];
    const pipeTables = new Set<number>();
    doc.descendants((node, pos) => {
      const offset = offsets.get(node)?.shift();
      if (offset !== undefined) {
        starts.push({ pos, offset });
        if (node.type.name === 'table' && text.startsWith('|', offset)) pipeTables.add(pos);
      }
      return true;
    });
    starts.sort((x, y) => x.offset - y.offset);

    // Offsets -> 0-based lines in our serialization
    const ours = fm + text.replace(/\s+$/, '') + '\n';
    const remap = actual !== null && actual !== ours ? lineMapping(ours, actual) : null;
    const lines = new Map<number, number>();
    let scanned = 0;
    let line = fmLines;
    for (const s of starts) {
      for (; scanned < s.offset && scanned < text.length; scanned++) if (text.charCodeAt(scanned) === 10) line++;
      lines.set(s.pos, (remap ? remap[Math.min(line, remap.length - 1)] : line) + 1);
    }
    return { lines, pipeTables, frontmatterLines: fmLines };
  }
}
