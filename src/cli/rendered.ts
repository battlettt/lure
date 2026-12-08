// What would a person see? Instead of reading the CSS, draw the page in headless Chrome. For each
// piece of text, take one screenshot as the page is and one with only that text made transparent
// (the CSS highlight API, so nothing moves). Words whose pixels do not change were not visible.
// Text painted by its background (background-clip: text) also loses that background in the second shot.
// Each screenshot covers only the piece of text being judged, so the page's length sets no limit.
// Needs a local Chrome, no packages. Page scripts are blocked by CSP and Chrome gets no network.

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { inflateSync } from 'node:zlib';

const CHROMES = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
export const findChrome = (): string | undefined => CHROMES.find((p) => p && existsSync(p));

export interface Image { width: number; height: number; channels: number; data: Uint8Array }

/** Decodes the 8-bit, non-interlaced RGB and RGBA PNGs that Chrome writes. */
export function decodePng(png: Buffer): Image {
  let width = 0, height = 0, channels = 0;
  const idat: Buffer[] = [];
  for (let p = 8; p < png.length;) {
    const len = png.readUInt32BE(p), type = png.toString('latin1', p + 4, p + 8), body = png.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      channels = body[9] === 6 ? 4 : body[9] === 2 ? 3 : 0;
      if (body[8] !== 8 || !channels || body[12]) throw new Error('unsupported PNG');
    } else if (type === 'IDAT') idat.push(body);
    p += len + 12;
  }
  const raw = inflateSync(Buffer.concat(idat)), stride = width * channels, data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? data[dst + i - channels] : 0;
      const b = y ? data[dst + i - stride] : 0;
      const c = y && i >= channels ? data[dst + i - stride - channels] : 0;
      let pred = 0;
      if (filter === 1) pred = a;
      else if (filter === 2) pred = b;
      else if (filter === 3) pred = (a + b) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      data[dst + i] = raw[src + i] + pred;
    }
  }
  return { width, height, channels, data };
}

export interface Box { x: number; y: number; w: number; h: number }
/** A pixel counts as ink when a channel changes by at least this much out of 255. */
export const MIN_CHANGE = 48;

/** Pixels inside the boxes that clearly differ between two screenshots. */
export function inkIn(a: Image, b: Image, boxes: Box[]): number {
  if (a.width !== b.width || a.height !== b.height || a.channels !== b.channels) throw new Error('screenshots differ in size');
  let n = 0;
  for (const r of boxes) {
    const x1 = Math.min(a.width, Math.ceil(r.x + r.w)), y1 = Math.min(a.height, Math.ceil(r.y + r.h));
    for (let y = Math.max(0, Math.floor(r.y)); y < y1; y++) for (let x = Math.max(0, Math.floor(r.x)); x < x1; x++) {
      const i = (y * a.width + x) * a.channels;
      let d = 0;
      for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(a.data[i + k] - b.data[i + k]));
      if (d >= MIN_CHANGE) n++;
    }
  }
  return n;
}

const SCALE = 2, WIDTH = 1280, MAX_HEIGHT = 4000; // MAX_HEIGHT now caps one piece of text, not the page
/** Ink a word needs per letter, in screenshot pixels, and the height a person can read. */
const MIN_INK = 4, MIN_LINE = 7;

// Runs inside the page, through the debugger (so the page's CSP does not stop it).
const PREPARE = `(() => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync('::highlight(lure){color:transparent;-webkit-text-fill-color:transparent;-webkit-text-stroke-color:transparent;text-shadow:none;text-decoration-color:transparent} [data-lure-bg]{background:none!important}');
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  const items = [], walk = (el) => {
    for (const n of el.childNodes) {
      if (n.nodeType === 3 && n.data.trim()) items.push({ node: n });
      else if (n.nodeType === 1) {
        if (n.tagName === 'IMG' && n.alt) items.push({ img: n });
        else if (!['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(n.tagName)) walk(n);
      }
    }
  };
  walk(document.body);
  window.__lure = items;
  return items.length;
})()`;

const READ = (i: number) => `(() => {
  const it = window.__lure[${i}], el = it.img || it.node.parentElement;
  for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
    const s = getComputedStyle(e);
    if (/auto|scroll/.test(s.overflowX + s.overflowY) && e.clientWidth >= 40 && e.clientHeight >= 20) {
      const r = new Range(); r.selectNode(it.img || it.node);
      const q = r.getBoundingClientRect(), b = e.getBoundingClientRect();
      if (/auto|scroll/.test(s.overflowY)) e.scrollTop += q.top - b.top;
      if (/auto|scroll/.test(s.overflowX)) e.scrollLeft += q.left - b.left;
    }
  }
  const box = (r) => ({ x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height });
  if (it.img) return { alt: it.img.alt, box: box(it.img.getBoundingClientRect()), shown: it.img.checkVisibility({ opacityProperty: true, visibilityProperty: true }) };
  const words = [...it.node.data.matchAll(/\\S+/g)].map((m) => {
    const r = new Range(); r.setStart(it.node, m.index); r.setEnd(it.node, m.index + m[0].length);
    return { w: m[0], boxes: [...r.getClientRects()].map(box) };
  });
  const all = new Range(); all.selectNodeContents(it.node);
  CSS.highlights.set('lure', new Highlight(all));
  for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
    const s = getComputedStyle(e);
    if (s.backgroundClip === 'text' || s.webkitBackgroundClip === 'text') e.setAttribute('data-lure-bg', '');
  }
  return { words };
})()`;

const CLEAR = `CSS.highlights.clear(); for (const e of document.querySelectorAll('[data-lure-bg]')) e.removeAttribute('data-lure-bg')`;

/** The part of the page worth photographing for these boxes: whole pixels, inside the page's width and length, at most MAX_HEIGHT tall. */
export function around(boxes: Box[], pageHeight: number): Box | undefined {
  if (!boxes.length) return undefined;
  const x0 = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.x)))), y0 = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.y))));
  const x1 = Math.min(WIDTH, Math.ceil(Math.max(...boxes.map((b) => b.x + b.w))));
  const y1 = Math.min(pageHeight, y0 + MAX_HEIGHT, Math.ceil(Math.max(...boxes.map((b) => b.y + b.h))));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : undefined;
}

type Item = { alt: string; box: Box; shown: boolean } | { words: { w: string; boxes: Box[] }[] };

export class Renderer {
  private id = 0;
  private buf = '';
  private waiting = new Map<number, { ok: (v: any) => void; bad: (e: Error) => void }>();
  private session = '';
  private constructor(private proc: ChildProcess, private dir: string) {
    const fail = (why: string) => { for (const w of this.waiting.values()) w.bad(new Error(why)); this.waiting.clear(); };
    proc.on('exit', () => fail('Chrome exited'));
    proc.on('error', (e) => fail(e.message));
    (proc.stdio[3] as Writable).on('error', (e) => fail(e.message));
    const out = proc.stdio[4] as Readable;
    out.setEncoding('utf8');
    out.on('data', (s: string) => {
      const parts = (this.buf + s).split('\0');
      this.buf = parts.pop()!;
      for (const p of parts) {
        const m = JSON.parse(p), w = this.waiting.get(m.id);
        if (!w) continue;
        this.waiting.delete(m.id);
        m.error ? w.bad(new Error(m.error.message)) : w.ok(m.result);
      }
    });
  }

  /** Chrome sometimes never answers its first message on a busy machine, so one fresh start is tried. */
  static async open(chrome = findChrome()): Promise<Renderer> {
    if (!chrome) throw new Error('no Chrome found; set CHROME_PATH');
    try { return await Renderer.start(chrome); } catch { return Renderer.start(chrome); }
  }

  private static async start(chrome: string): Promise<Renderer> {
    const dir = mkdtempSync(join(tmpdir(), 'lure-chrome-'));
    const proc = spawn(chrome, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${dir}`, '--no-first-run', '--disable-gpu', '--hide-scrollbars', '--disable-lcd-text', '--host-resolver-rules=MAP * ~NOTFOUND', ...(process.env.CI ? ['--no-sandbox'] : [])], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    const r = new Renderer(proc, dir);
    try {
      const { targetId } = await r.send('Target.createTarget', { url: 'about:blank' });
      r.session = (await r.send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
      await r.send('Page.enable');
      // a dark system theme would draw black text on a dark blank page
      await r.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 255, g: 255, b: 255, a: 1 } });
      await r.send('Emulation.setEmulatedMedia', { media: 'screen', features: [{ name: 'prefers-color-scheme', value: 'light' }] });
      await r.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: 800, deviceScaleFactor: SCALE, mobile: false });
      return r;
    } catch (e) { await r.close(); throw e; }
  }

  private send(method: string, params: object = {}): Promise<any> {
    const id = ++this.id;
    return new Promise((ok, bad) => {
      const t = setTimeout(() => { this.waiting.delete(id); bad(new Error(`${method} timed out`)); }, 20_000);
      this.waiting.set(id, { ok: (v) => { clearTimeout(t); ok(v); }, bad: (e) => { clearTimeout(t); bad(e); } });
      (this.proc.stdio[3] as Writable).write(JSON.stringify({ id, method, params, ...(this.session ? { sessionId: this.session } : {}) }) + '\0');
    });
  }
  private async run<T>(expression: string): Promise<T> {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  private async shot(clip: Box): Promise<Image> {
    const r = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: clip.x, y: clip.y, width: clip.w, height: clip.h, scale: 1 } });
    return decodePng(Buffer.from(r.data, 'base64'));
  }

  /** The text a person would see, in document order, words separated by single spaces. */
  async visibleText(html: string): Promise<string> {
    const csp = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">`;
    const { frameTree } = await this.send('Page.getFrameTree');
    await this.send('Page.navigate', { url: 'about:blank' });
    await this.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: csp + html });
    await this.run(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))`);
    const count = await this.run<number>(PREPARE);
    const pageHeight = Math.max(800, await this.run<number>('document.documentElement.scrollHeight'));
    const out: string[] = [];
    for (let i = 0; i < count; i++) {
      await this.run(CLEAR);
      const item = await this.run<Item>(READ(i));
      if ('alt' in item) {
        const b = item.box;
        if (item.shown && b.w >= 16 && b.h >= 16 && b.x + b.w > 0 && b.y + b.h > 0 && b.x < WIDTH) out.push(...item.alt.split(/\s+/));
        continue;
      }
      const clip = around(item.words.flatMap((w) => w.boxes), pageHeight);
      if (!clip) continue;
      const without = await this.shot(clip);
      await this.run(CLEAR);
      const asIs = await this.shot(clip);
      let last = false;
      for (const { w, boxes } of item.words) {
        const letters = (w.match(/[\p{L}\p{N}]/gu) ?? []).length;
        // a lone dash or bullet has too little ink to judge, so it follows the word before it
        if (letters) last = boxes.some((b) => b.h >= MIN_LINE) && inkIn(asIs, without, boxes.map((b) => ({ x: (b.x - clip.x) * SCALE, y: (b.y - clip.y) * SCALE, w: b.w * SCALE, h: b.h * SCALE }))) >= MIN_INK * letters;
        if (last) out.push(w);
      }
    }
    return out.join(' ');
  }

  async close(): Promise<void> {
    if (this.proc.exitCode === null && this.proc.signalCode === null && this.proc.pid) {
      const gone = new Promise((r) => this.proc.once('exit', r));
      const kill = setTimeout(() => this.proc.kill('SIGKILL'), 5000);
      this.session = '';
      this.send('Browser.close').catch(() => {});
      await gone;
      clearTimeout(kill);
    }
    // Chrome's helper processes can still be writing here for a moment
    try { rmSync(this.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* a leftover temp folder is harmless */ }
  }
}
