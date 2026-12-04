// Which parts of an HTML source would a person never see? Reads inline styles, simple <style>
// rules, the hidden attribute, <template> and tiny images, and follows element nesting, so a
// hidden element is removed with everything inside it. It is not a browser: no specificity,
// no layout, no scripts, no external stylesheets, no selectors with spaces or pseudo-classes.

import { decodeEntities } from './htmltext';

type Decls = Record<string, string>;
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const CLOSES_P = new Set(['address', 'article', 'aside', 'blockquote', 'div', 'dl', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul']);
const SELF_SIBLING = new Set(['li', 'dt', 'dd', 'tr', 'td', 'th', 'option']);
const TOKEN = /<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>|<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/gi;

function decls(css: string): Decls {
  const out: Decls = {};
  for (const part of css.replace(/\/\*[\s\S]*?\*\//g, '').split(';')) {
    const i = part.indexOf(':');
    if (i > 0) out[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).replace(/!\s*important/i, '').trim().toLowerCase();
  }
  return out;
}

function attrs(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of src.matchAll(/([a-z][\w:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/gi)) {
    out[m[1].toLowerCase()] ??= decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}

const NAMED: Record<string, string> = { white: 'ffffff', black: '000000', red: 'ff0000', gray: '808080', grey: '808080', silver: 'c0c0c0', blue: '0000ff', green: '008000', yellow: 'ffff00' };
function colour(v: string | undefined): string | null {
  const s = v ?? '';
  const hex = s.match(/#([0-9a-f]{3,8})\b/);
  if (hex) {
    const h = hex[1].length <= 4 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    return h.length === 8 && h.endsWith('00') ? 'transparent' : h.slice(0, 6);
  }
  const rgb = s.match(/rgba?\(([^)]*)\)/);
  if (rgb) {
    const p = rgb[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
    if (p.length > 3 && p[3] === 0) return 'transparent';
    return p.slice(0, 3).map((n) => Math.round(n).toString(16).padStart(2, '0')).join('');
  }
  if (/\btransparent\b/.test(s)) return 'transparent';
  const word = s.split(/\s+/).find((w) => NAMED[w]);
  return word ? NAMED[word] : null;
}

const px = (v: string | undefined): number | null => {
  const m = v?.match(/^(-?[\d.]+)(px|pt|r?em|%|vw|vh)?$/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return m[2] === 'em' || m[2] === 'rem' ? n * 16 : m[2] === 'vw' || m[2] === 'vh' || m[2] === '%' ? n * 10 : n;
};

export function hidesText(d: Decls): boolean {
  if (d.display === 'none' || d.visibility === 'hidden' || d.visibility === 'collapse' || d['content-visibility'] === 'hidden') return true;
  if (d.opacity !== undefined && parseFloat(d.opacity) <= (d.opacity.endsWith('%') ? 10 : 0.1)) return true;
  const size = px(d['font-size']);
  if (size !== null && size <= 2 && !d['font-size'].endsWith('%')) return true;
  if (d['font-size'] === '0%') return true;
  const fg = colour(d.color);
  const bg = colour(d['background-color'] ?? d.background);
  if (fg === 'transparent' || (fg !== null && fg === bg)) return true;
  if ((px(d['text-indent']) ?? 0) <= -100) return true;
  if (['absolute', 'fixed', 'relative', undefined].includes(d.position)) {
    for (const side of ['left', 'right', 'top', 'bottom']) if ((px(d[side]) ?? 0) <= -100 && !d[side].endsWith('%')) return true;
  }
  if (['margin-left', 'margin-top'].some((k) => (px(d[k]) ?? 0) <= -999)) return true;
  const clipped = /hidden|clip/.test(d.overflow ?? '');
  if (clipped && ['height', 'max-height', 'width', 'max-width'].some((k) => { const n = px(d[k]); return n !== null && n <= 1; })) return true;
  if (/scale(?:3d|x|y)?\(\s*0(?:\.0*)?\s*[,)]/.test(d.transform ?? '')) return true;
  if (/inset\(\s*(?:100|[5-9]\d)%|circle\(\s*0/.test(d['clip-path'] ?? '')) return true;
  return /^rect\(\s*[01](?:px)?[\s,]+[01](?:px)?[\s,]+[01](?:px)?[\s,]+[01](?:px)?\s*\)$/.test(d.clip ?? '');
}

interface Rule { tag?: string; id?: string; classes: string[]; d: Decls }
function sheetRules(html: string): Rule[] {
  const rules: Rule[] = [];
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) {
    let css = m[1].replace(/\/\*[\s\S]*?\*\//g, '');
    css = css.replace(/@[^{};]*;/g, '').replace(/@[^{}]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
    for (const r of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      for (const sel of r[1].split(',')) {
        const s = sel.trim().match(/^([a-z][a-z0-9]*)?((?:[.#][\w-]+)*)$/i);
        if (!s || !s[0]) continue;
        const bits = s[2].match(/[.#][\w-]+/g) ?? [];
        rules.push({ tag: s[1]?.toLowerCase(), id: bits.find((b) => b[0] === '#')?.slice(1), classes: bits.filter((b) => b[0] === '.').map((b) => b.slice(1)), d: decls(r[2]) });
      }
    }
  }
  return rules;
}

function hiddenTag(tag: string, a: Record<string, string>, rules: Rule[]): boolean {
  if (tag === 'template' || 'hidden' in a) return true;
  if (tag === 'img') {
    const tiny = (v?: string) => v !== undefined && /^[01](?:px)?$/.test(v.trim());
    if ((tiny(a.width) && tiny(a.height)) || /spacer\.gif/i.test(a.src ?? '')) return true;
  }
  const classes = (a.class ?? '').split(/\s+/);
  const d: Decls = {};
  for (const r of rules) {
    if ((!r.tag || r.tag === tag) && (!r.id || r.id === a.id) && r.classes.every((c) => classes.includes(c))) Object.assign(d, r.d);
  }
  return hidesText(Object.assign(d, decls(a.style ?? '')));
}

/**
 * Remove what a person could not see. A hidden element that is never closed hides the rest of a
 * page, as in a browser, when `wholePage` is set. In raw text (a file that quotes some HTML) that
 * could delete everything after it, so an element that is never closed is left alone there.
 */
export function stripHiddenHtml(html: string, opts?: { wholePage?: boolean }): string {
  const rules = sheetRules(html);
  let out = '';
  for (let rest = html; ;) {
    const r = scan(rest, rules);
    out += r.out;
    if (!r.unclosed || opts?.wholePage) return out;
    // Keep the opening tag and carry on after it, so it cannot shelter a hidden element that is closed.
    out += r.unclosed.open;
    rest = r.unclosed.rest;
  }
}

function scan(html: string, rules: Rule[]): { out: string; unclosed?: { open: string; rest: string } } {
  let out = '';
  let afterOpen = 0;
  let at = 0;
  let start = -1; // where the current hidden element began
  let inner: string[] = []; // open tags from the hidden element inwards
  const outer: string[] = []; // open tags around it
  for (const m of html.matchAll(TOKEN)) {
    if (!m[3]) continue;
    const tag = m[3].toLowerCase();
    const closing = m[2] === '/';
    const end = m.index + m[0].length;
    if (start >= 0) {
      const root = inner[0];
      if (closing) {
        const i = inner.lastIndexOf(tag);
        if (i > 0) inner.length = i;
        else if (i === 0) { at = end; start = -1; }
        else if (outer.includes(tag)) { at = m.index; start = -1; outer.length = outer.lastIndexOf(tag); }
        continue;
      }
      const implied = inner.length === 1 && ((root === 'p' && CLOSES_P.has(tag)) || (SELF_SIBLING.has(root) && tag === root));
      if (!implied) { if (!VOID.has(tag)) inner.push(tag); continue; }
      at = m.index;
      start = -1;
    }
    if (closing) { const i = outer.lastIndexOf(tag); if (i >= 0) outer.length = i; continue; }
    if (hiddenTag(tag, attrs(m[4]), rules)) {
      out += html.slice(at, m.index);
      at = end;
      if (!VOID.has(tag)) { start = m.index; afterOpen = end; inner = [tag]; }
    } else if (!VOID.has(tag)) outer.push(tag);
  }
  if (start >= 0) return { out, unclosed: { open: html.slice(start, afterOpen), rest: html.slice(afterOpen) } };
  return { out: out + html.slice(at) };
}
