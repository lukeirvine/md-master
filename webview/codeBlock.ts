import type { Editor } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { common, createLowlight } from 'lowlight';
import { ICONS } from './blocks';

/**
 * Code blocks with syntax coloring (highlight.js grammars via lowlight) and a Notion-style
 * language picker in the top-left corner. The language is the fence's info string
 * (```ts), so the markdown stays standard.
 */

const lowlight = createLowlight(common);

/**
 * The tiptap plugin guesses the language of blocks without a (known) one. Guesses are slow
 * and often wrong, so a block without a language, or with one we can't color (```mermaid),
 * stays plain.
 */
const plainWhenUnknown = {
  ...lowlight,
  highlightAuto: (code: string) => lowlight.highlight('plaintext', code),
};

interface Lang {
  /** What the picker writes after the fence. '' = no language. */
  id: string;
  label: string;
  /** Other fence names that mean this language (for the label and for searching). */
  aliases?: string[];
}

/** Every language in lowlight's `common` set worth offering, alphabetically. */
const LANGUAGES: Lang[] = [
  { id: '', label: 'Plain text', aliases: ['plaintext', 'text', 'txt'] },
  { id: 'arduino', label: 'Arduino', aliases: ['ino'] },
  { id: 'bash', label: 'Bash', aliases: ['sh', 'zsh'] },
  { id: 'c', label: 'C', aliases: ['h'] },
  { id: 'cpp', label: 'C++', aliases: ['c++', 'cc', 'cxx', 'hpp', 'hh', 'hxx', 'h++'] },
  { id: 'csharp', label: 'C#', aliases: ['cs', 'c#'] },
  { id: 'css', label: 'CSS' },
  { id: 'diff', label: 'Diff', aliases: ['patch'] },
  { id: 'go', label: 'Go', aliases: ['golang'] },
  { id: 'graphql', label: 'GraphQL', aliases: ['gql'] },
  { id: 'html', label: 'HTML', aliases: ['xhtml'] },
  { id: 'ini', label: 'INI / TOML', aliases: ['toml'] },
  { id: 'java', label: 'Java', aliases: ['jsp'] },
  { id: 'javascript', label: 'JavaScript', aliases: ['js', 'jsx', 'mjs', 'cjs'] },
  { id: 'json', label: 'JSON', aliases: ['jsonc', 'json5'] },
  { id: 'kotlin', label: 'Kotlin', aliases: ['kt', 'kts'] },
  { id: 'less', label: 'Less' },
  { id: 'lua', label: 'Lua' },
  { id: 'makefile', label: 'Makefile', aliases: ['mk', 'mak', 'make'] },
  { id: 'markdown', label: 'Markdown', aliases: ['md', 'mkdown', 'mkd'] },
  { id: 'objectivec', label: 'Objective-C', aliases: ['objc', 'mm', 'objective-c', 'obj-c'] },
  { id: 'perl', label: 'Perl', aliases: ['pl', 'pm'] },
  { id: 'php', label: 'PHP' },
  { id: 'python', label: 'Python', aliases: ['py', 'gyp', 'ipython'] },
  { id: 'r', label: 'R' },
  { id: 'ruby', label: 'Ruby', aliases: ['rb', 'gemspec', 'podspec', 'thor', 'irb'] },
  { id: 'rust', label: 'Rust', aliases: ['rs'] },
  { id: 'scss', label: 'SCSS' },
  { id: 'shell', label: 'Shell session', aliases: ['console', 'shellsession'] },
  { id: 'sql', label: 'SQL' },
  { id: 'swift', label: 'Swift' },
  { id: 'typescript', label: 'TypeScript', aliases: ['ts', 'tsx', 'mts', 'cts'] },
  { id: 'vbnet', label: 'VB.NET', aliases: ['vb'] },
  { id: 'wasm', label: 'WebAssembly' },
  { id: 'xml', label: 'XML', aliases: ['rss', 'atom', 'xsd', 'xsl', 'plist', 'svg'] },
  { id: 'yaml', label: 'YAML', aliases: ['yml'] },
];

export function findLang(language: string | null | undefined): Lang | undefined {
  const l = (language ?? '').toLowerCase();
  return LANGUAGES.find((x) => x.id === l || x.aliases?.includes(l));
}

/** The picker's label: the language's name, or the fence text as written if we don't know it. */
function labelFor(language: string | null | undefined): string {
  return findLang(language)?.label ?? language!;
}

// ---------------------------------------------------------------- picker popover

class LanguagePicker {
  private el: HTMLDivElement;
  private input: HTMLInputElement;
  private list: HTMLDivElement;
  private items: Lang[] = [];
  private index = 0;
  private current: Lang | undefined;
  private onPick: ((lang: Lang) => void) | null = null;
  private onClose: (() => void) | null = null;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'mm-popover lang-menu';
    this.input = document.createElement('input');
    this.input.type = 'text';
    this.input.placeholder = 'Search for a language…';
    this.input.spellcheck = false;
    this.list = document.createElement('div');
    this.list.className = 'lang-list';
    this.el.append(this.input, this.list);
    document.body.appendChild(this.el);

    // Clicking a row must not blur the input (which would close the menu first)
    this.list.addEventListener('mousedown', (e) => e.preventDefault());
    this.input.addEventListener('input', () => this.filter());
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          this.select(this.index + 1);
          break;
        case 'ArrowUp':
          e.preventDefault();
          this.select(this.index - 1);
          break;
        case 'Enter':
        case 'Tab':
          e.preventDefault();
          if (this.items[this.index]) this.pick(this.items[this.index]);
          break;
        case 'Escape':
          e.preventDefault();
          this.close();
          break;
      }
    });
    this.input.addEventListener('blur', () => this.close());
    window.addEventListener('resize', () => this.close());
    // The page scrolling would leave the menu behind; the list scrolling inside it is fine
    document.addEventListener(
      'scroll',
      (e) => {
        if (!this.el.contains(e.target as Node)) this.close();
      },
      true,
    );
  }

  get isOpen() {
    return this.el.classList.contains('visible');
  }

  open(anchor: HTMLElement, language: string | null, onPick: (lang: Lang) => void, onClose: () => void) {
    this.close();
    this.current = findLang(language);
    this.onPick = onPick;
    this.onClose = onClose;
    this.input.value = '';
    this.filter();
    this.el.classList.add('visible');

    const r = anchor.getBoundingClientRect();
    const h = this.el.offsetHeight;
    const w = this.el.offsetWidth;
    const below = r.bottom + 4;
    const top = below + h > window.innerHeight - 8 && r.top - h - 4 > 8 ? r.top - h - 4 : below;
    this.el.style.top = `${top}px`;
    this.el.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`;
    this.input.focus();
    // Start with the current language highlighted, so Enter keeps it
    if (this.current) this.select(this.items.indexOf(this.current));
  }

  close() {
    if (!this.isOpen) return;
    this.el.classList.remove('visible');
    const done = this.onClose;
    this.onPick = this.onClose = null;
    done?.();
  }

  private filter() {
    const q = this.input.value.trim().toLowerCase();
    // Exact names first ("js" → JavaScript), then names starting with the query ("s" → SQL),
    // then aliases starting with it ("sh" → Bash), then names containing it
    const rank = (l: Lang) => {
      const label = l.label.toLowerCase();
      if (label === q || l.id === q || l.aliases?.includes(q)) return 0;
      if (label.startsWith(q) || l.id.startsWith(q)) return 1;
      if (l.aliases?.some((a) => a.startsWith(q))) return 2;
      if (label.includes(q)) return 3;
      return -1;
    };
    this.items = !q
      ? LANGUAGES
      : LANGUAGES.map((l) => ({ l, r: rank(l) }))
          .filter((x) => x.r >= 0)
          .sort((a, b) => a.r - b.r)
          .map((x) => x.l);
    this.index = 0;
    this.render();
  }

  private render() {
    this.list.innerHTML = '';
    if (!this.items.length) {
      const none = document.createElement('div');
      none.className = 'menu-heading';
      none.textContent = 'No results';
      this.list.appendChild(none);
      return;
    }
    this.items.forEach((lang, i) => {
      const row = document.createElement('div');
      row.className = 'menu-item compact' + (i === this.index ? ' selected' : '');
      const text = document.createElement('span');
      text.className = 'text';
      text.textContent = lang.label;
      row.appendChild(text);
      if (lang === this.current) {
        const check = document.createElement('span');
        check.className = 'checkmark';
        check.innerHTML = ICONS.check;
        row.appendChild(check);
      }
      row.addEventListener('mousemove', () => {
        if (this.index !== i) this.select(i, false);
      });
      row.addEventListener('click', () => this.pick(lang));
      this.list.appendChild(row);
    });
  }

  private select(i: number, scroll = true) {
    if (!this.items.length) return;
    const rows = this.list.querySelectorAll('.menu-item');
    rows[this.index]?.classList.remove('selected');
    this.index = (i + this.items.length) % this.items.length;
    const row = rows[this.index] as HTMLElement | undefined;
    row?.classList.add('selected');
    if (scroll) row?.scrollIntoView({ block: 'nearest' });
  }

  private pick(lang: Lang) {
    const cb = this.onPick;
    this.onPick = null;
    cb?.(lang);
    this.close();
  }
}

let picker: LanguagePicker | null = null;

/** Puts text on the clipboard; false if the webview wouldn't allow it. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older webviews: the legacy way, through a hidden textarea
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

// ---------------------------------------------------------------- the node

export const MdCodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const dom = document.createElement('div');
      dom.className = 'mm-code';

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'mm-code-lang';
      button.contentEditable = 'false';
      button.tabIndex = -1;
      const label = document.createElement('span');
      button.append(label);
      button.insertAdjacentHTML('beforeend', ICONS.chevron);

      const pre = document.createElement('pre');
      // Code isn't prose: no red squiggles or autocorrect
      pre.spellcheck = false;
      pre.setAttribute('autocorrect', 'off');
      pre.setAttribute('autocapitalize', 'off');
      const code = document.createElement('code');
      pre.appendChild(code);

      // Both icons live in the button; the `mm-copied` class swaps them (the HTML export's
      // script does the same, so the button works there too)
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'mm-code-copy';
      copy.contentEditable = 'false';
      copy.tabIndex = -1;
      copy.title = 'Copy code';
      copy.innerHTML = ICONS.copy + ICONS.check;
      dom.append(button, copy, pre);

      let current: PmNode = node;
      const render = () => {
        const language = current.attrs.language as string | null;
        label.textContent = language ? labelFor(language) : 'Plain text';
        button.classList.toggle('empty', !language);
        button.title = (editor as Editor).isEditable ? 'Change the language' : '';
        code.className = language ? `language-${language}` : '';
      };
      render();

      // Keep the editor's selection where it is while the picker opens
      button.addEventListener('mousedown', (e) => e.preventDefault());
      button.addEventListener('click', () => {
        if (!editor.isEditable) return;
        picker ??= new LanguagePicker();
        dom.classList.add('picking');
        picker.open(
          button,
          current.attrs.language,
          (lang) => {
            const pos = typeof getPos === 'function' ? getPos() : undefined;
            if (pos === undefined || findLang(current.attrs.language) === lang) return;
            editor.view.dispatch(
              editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, language: lang.id || null }),
            );
          },
          () => {
            dom.classList.remove('picking');
            // Back to typing in this block (keep the caret if it's already in it)
            const pos = typeof getPos === 'function' ? getPos() : undefined;
            const { from, to } = editor.state.selection;
            if (pos === undefined || (from > pos && to < pos + current.nodeSize)) editor.view.focus();
            else editor.chain().setTextSelection(pos + current.nodeSize - 1).focus().run();
          },
        );
      });

      // Copying shouldn't move the caret or select the block
      copy.addEventListener('mousedown', (e) => e.preventDefault());
      let copiedTimer = 0;
      copy.addEventListener('click', async () => {
        if (!(await copyText(current.textContent))) return;
        copy.classList.add('mm-copied');
        copy.title = 'Copied!';
        clearTimeout(copiedTimer);
        copiedTimer = window.setTimeout(() => {
          copy.classList.remove('mm-copied');
          copy.title = 'Copy code';
        }, 1500);
      });

      return {
        dom,
        contentDOM: code,
        update: (updated) => {
          if (updated.type !== current.type) return false;
          current = updated;
          render();
          return true;
        },
        // The buttons aren't document content: ProseMirror shouldn't react to them
        stopEvent: (e) => button.contains(e.target as Node) || copy.contains(e.target as Node),
        ignoreMutation: (m) => m.type !== 'selection' && !code.contains(m.target),
      };
    };
  },
}).configure({ lowlight: plainWhenUnknown });
