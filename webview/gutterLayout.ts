/** Something in the page to number: `count` consecutive file lines starting at `line`. */
export interface GutterTarget {
  el: HTMLElement;
  line: number;
  /** Lines that each take one line-height (code blocks, open frontmatter). Default 1. */
  count?: number;
}

/**
 * Draw line numbers into `gutter` (absolutely positioned inside `page`), each beside the
 * first line of its target and on the same baseline. Returns the number elements, one array
 * per target. Also runs inside exported HTML pages (serialized with toString()), so it must
 * not reference anything outside itself.
 */
export function drawLineNumbers(page: HTMLElement, gutter: HTMLElement, targets: GutterTarget[]): HTMLElement[][] {
  const origin = page.getBoundingClientRect().top;
  const frag = document.createDocumentFragment();
  const out: HTMLElement[][] = [];

  for (const t of targets) {
    const els: HTMLElement[] = [];
    out.push(els);
    const r = t.el.getBoundingClientRect();
    if (!r.height && !r.width) continue; // not rendered
    const cs = getComputedStyle(t.el);
    const size = parseFloat(cs.fontSize) || 16;
    const lh = parseFloat(cs.lineHeight) || size * 1.2;
    const top = r.top + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.paddingTop) || 0);
    const count = t.count ?? 1;
    // Something thinner than a line (a rule): center the number on it instead
    const thin = count === 1 && r.height < lh;

    for (let i = 0; i < count; i++) {
      const el = document.createElement('div');
      el.className = thin ? 'ln ln-center' : 'ln';
      el.style.top = `${(thin ? r.top + r.height / 2 - lh / 2 : top + i * lh) - origin}px`;
      el.style.height = el.style.lineHeight = `${lh}px`;
      if (!thin) {
        // The block's own font, so the (smaller) number sits on the same baseline as its text
        el.style.fontSize = cs.fontSize;
        el.style.fontFamily = cs.fontFamily;
      }
      const num = document.createElement('span');
      num.textContent = String(t.line + i);
      el.appendChild(num);
      frag.appendChild(el);
      els.push(el);
    }
  }

  gutter.textContent = '';
  gutter.appendChild(frag);
  return out;
}
