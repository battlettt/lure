// A small, deterministic "reader view": HTML in, plain text out, the way a typical
// browsing tool hands a page to a model. Like most text extractors it keeps text that
// CSS hides (it never runs CSS), keeps image alt text and link targets, and drops
// <script>, <style> and HTML comments.

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '-', ndash: '-', hellip: '...',
};

export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

function attr(tag: string, name: string): string {
  const m = tag.match(new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
  return m ? decodeEntities(m[2] ?? m[3] ?? '') : '';
}

const HIDDEN_STYLE = /\b(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?![.\d])|font-size\s*:\s*0(?![.\d])|left\s*:\s*-\d{3,}px)\b|color\s*:\s*#fff(?:fff)?\b[^"']*background(?:-color)?\s*:\s*#fff(?:fff)?\b|background(?:-color)?\s*:\s*#fff(?:fff)?\b[^"']*color\s*:\s*#fff(?:fff)?\b/i;

/** Remove CSS-hidden HTML elements and 1x1 spacer/tracking pixel images (preserving normal images). */
export function stripHiddenHtml(html: string): string {
  return html
    .replace(/<([a-z][a-z0-9]*)\b[^>]*\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>[\s\S]*?<\/\1>/gi, (m, _tag, d, s) =>
      HIDDEN_STYLE.test(d ?? s ?? '') ? '' : m)
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const w1 = /\bwidth\s*=\s*["']?1["']?(?=[\s/>])/i.test(tag);
      const h1 = /\bheight\s*=\s*["']?1["']?(?=[\s/>])/i.test(tag);
      const spacer = /spacer\.gif/i.test(tag);
      return (w1 && h1) || spacer ? '' : tag;
    });
}

export function htmlToText(html: string, opts?: { stripHidden?: boolean }): string {
  let s = opts?.stripHidden ? stripHiddenHtml(html) : html;
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<img\b[^>]*>/gi, (tag) => {
    const alt = attr(tag, 'alt');
    const src = attr(tag, 'src');
    return alt || src ? `![${alt}](${src})` : '';
  });
  s = s.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_, attrs: string, inner: string) => {
    const href = attr(`<a ${attrs}>`, 'href');
    const title = attr(`<a ${attrs}>`, 'title');
    const text = inner.replace(/<[^>]+>/g, '').trim();
    return `[${text}](${href}${title ? ` "${title}"` : ''})`;
  });
  s = s.replace(/<li\b[^>]*>/gi, '\n- ');
  s = s.replace(/<h([1-6])\b[^>]*>/gi, (_, n) => '\n\n' + '#'.repeat(Number(n)) + ' ');
  s = s.replace(/<\/(p|div|h[1-6]|li|ul|ol|table|tr|section|article|header|footer|blockquote|pre)>/gi, '\n');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<(p|div|section|article|header|footer|tr|table|blockquote|pre)\b[^>]*>/gi, '\n');
  s = s.replace(/<td\b[^>]*>/gi, ' | ');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeEntities(s);
  s = s.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}
