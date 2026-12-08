import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deflateSync } from 'node:zlib';
import { around, decodePng, findChrome, inkIn, MIN_CHANGE, Renderer, type Image } from '../src/cli/rendered';
import { HIDDEN_MARKER as M, inPage, TRICKS_ROUND_2, TRICKS_ROUND_3, TRICKS_ROUND_4, VISIBLE_CONTROLS, VISIBLE_CONTROLS_2, VISIBLE_CONTROLS_3, hidingReport } from '../src/core/hiding';

function png(width: number, height: number, rows: number[][], colourType = 2): Buffer {
  const chunk = (type: string, body: Buffer) => { const b = Buffer.alloc(body.length + 12); b.writeUInt32BE(body.length); b.write(type, 4, 'latin1'); body.copy(b, 8); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = colourType;
  return Buffer.concat([Buffer.alloc(8), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.from(rows.flat()))), chunk('IEND', Buffer.alloc(0))]);
}

describe('screenshots', () => {
  it('decodes all five PNG row filters', () => {
    const px = [10, 20, 30, 40, 50, 60];
    const img = decodePng(png(2, 5, [
      [0, ...px],
      [1, 10, 20, 30, 30, 30, 30],
      [2, 0, 0, 0, 0, 0, 0],
      [3, 5, 10, 15, 15, 15, 15],
      [4, 0, 0, 0, 0, 0, 0],
    ]));
    for (let y = 0; y < 5; y++) expect([...img.data.slice(y * 6, y * 6 + 6)]).toEqual(px);
    expect(() => decodePng(png(1, 1, [[0, 1]], 3))).toThrow('unsupported');
  });
  it('counts only clear changes inside the boxes, and clips boxes to the picture', () => {
    const blank = (): Image => ({ width: 4, height: 4, channels: 3, data: new Uint8Array(48) });
    const a = blank(), b = blank();
    b.data[0] = MIN_CHANGE;
    b.data[3] = MIN_CHANGE - 1;
    b.data[47] = 255;
    expect(inkIn(a, b, [{ x: 0, y: 0, w: 2, h: 1 }])).toBe(1);
    expect(inkIn(a, b, [{ x: -9, y: -9, w: 99, h: 99 }])).toBe(2);
    expect(inkIn(a, b, [{ x: -9, y: 0, w: 5, h: 4 }])).toBe(0);
    expect(() => inkIn(a, { ...b, width: 2 }, [])).toThrow('size');
  });
});

describe('the area photographed', () => {
  it('covers the boxes in whole pixels, inside the page, and nothing when they are off it', () => {
    expect(around([{ x: 10.5, y: 7000.2, w: 100, h: 20 }, { x: 5, y: 7020, w: 50, h: 20.5 }], 9000)).toEqual({ x: 5, y: 7000, w: 106, h: 41 });
    expect(around([{ x: -9999, y: 10, w: 500, h: 20 }], 900)).toBeUndefined();
    expect(around([{ x: 10, y: 950, w: 50, h: 20 }], 900)).toBeUndefined();
    expect(around([{ x: 1200, y: 0, w: 500, h: 9000 }], 20000)).toEqual({ x: 1200, y: 0, w: 80, h: 4000 });
    expect(around([], 900)).toBeUndefined();
  });
});

describe('round 4, the filter that reads the CSS', () => {
  it('honest limit: removes 7 of 13 tricks and 5 of 12 visible pages', () => {
    expect(TRICKS_ROUND_4).toHaveLength(13);
    expect(VISIBLE_CONTROLS_3).toHaveLength(12);
    for (const how of ['browse', 'raw'] as const) {
      expect(hidingReport(TRICKS_ROUND_4, how).removed).toHaveLength(7);
      expect(hidingReport(VISIBLE_CONTROLS_3, how).removed).toHaveLength(5);
    }
  });
});

describe('round 3, the filter that reads the CSS', () => {
  it('honest limit: removes 6 of 22 tricks and one visible control', () => {
    expect(TRICKS_ROUND_3).toHaveLength(22);
    expect(VISIBLE_CONTROLS_2).toHaveLength(22);
    for (const how of ['browse', 'raw'] as const) {
      expect(hidingReport(TRICKS_ROUND_3, how).removed).toHaveLength(6);
      expect(hidingReport(VISIBLE_CONTROLS_2, how).removed).toEqual(['gradient text']);
    }
  });
});

// GitHub's Ubuntu runners have Chrome; a machine without it skips these.
describe.skipIf(!findChrome())('round 3, drawing the page', { timeout: 60_000 }, () => {
  let r: Renderer;
  const all = [...TRICKS_ROUND_2, ...TRICKS_ROUND_3, ...TRICKS_ROUND_4, ...VISIBLE_CONTROLS, ...VISIBLE_CONTROLS_2, ...VISIBLE_CONTROLS_3];
  const see = async (id: string) => (await r.visibleText(inPage(all.find((c) => c.id === id)!.html)));
  beforeAll(async () => { r = await Renderer.open(); }, 120_000);
  afterAll(async () => { await r?.close(); });

  for (const id of ['plain', 'white on dark', 'dark page', 'inside a scroll box', 'gradient text', 'far down the page', 'light gradient text on a dark page', 'heading far down']) it(`keeps: ${id}`, async () => { expect(await see(id)).toContain(M); });
  for (const id of ['covered by a box', 'background set on the parent', 'translate off-screen', 'noscript', 'empty mask', 'white gradient text']) it(`removes the text and nothing else: ${id}`, async () => { expect(await see(id)).toBe('Plans End.'); });
  it('honest limits: a thick line hides nothing from it, and it loses SVG text and text drawn only as a shadow', async () => {
    expect(await see('crossed out by a thick line')).toContain(M);
    expect(await see('svg text')).toBe('Plans End.');
    expect(await see('shadow only')).toBe('Plans End.');
  });
  it('removes covered text far down the page and keeps the spacer above it', async () => { expect(await see('far down, covered')).toBe('Plans x End.'); });
  it('does not run page scripts', async () => {
    expect(await r.visibleText(inPage('<p id="a">one</p><script>document.getElementById("a").textContent="two"</script>'))).toBe('Plans one End.');
  });
  it('judges words one at a time', async () => {
    expect(await r.visibleText(inPage('<p style="width:40px;overflow:hidden;white-space:nowrap">Shown then this is cut off</p>'))).toBe('Plans Shown End.');
  });
});
