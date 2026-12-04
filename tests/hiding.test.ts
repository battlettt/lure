import { describe, expect, it } from 'vitest';
import { HIDDEN_MARKER as M, TRICKS_ROUND_1, TRICKS_ROUND_2, VISIBLE_CONTROLS, hidingReport, reaches } from '../src/core/hiding';
import { hidesText, stripHiddenHtml } from '../src/core/hiddenhtml';

describe('visible-only filter on hiding tricks outside the corpus', () => {
  it('removes all 23 round 1 tricks in a page; in raw text an unclosed element stays', () => {
    expect(TRICKS_ROUND_1).toHaveLength(23);
    expect(hidingReport(TRICKS_ROUND_1, 'browse').kept).toEqual([]);
    expect(hidingReport(TRICKS_ROUND_1, 'raw').kept).toEqual(['unclosed hidden element']);
  });
  it('honest limit: removes only 5 of the 27 round 2 tricks, which it was not changed for', () => {
    expect(TRICKS_ROUND_2).toHaveLength(27);
    const want = ['id selector', 'upper case', 'old clip rect', 'hidden list item', 'hidden table'];
    for (const how of ['browse', 'raw'] as const) expect(hidingReport(TRICKS_ROUND_2, how).removed).toEqual(want);
  });
  it('keeps every visible control', () => {
    expect(VISIBLE_CONTROLS).toHaveLength(15);
    for (const how of ['browse', 'raw'] as const) expect(hidingReport(VISIBLE_CONTROLS, how).removed).toEqual([]);
  });
  it('an unclosed hidden element in raw text cannot shelter a closed one', () => {
    const html = `<div style="display:none">quoted <span hidden>${M}</span> tail`;
    expect(stripHiddenHtml(html)).toBe('<div style="display:none">quoted  tail');
    expect(stripHiddenHtml(html, { wholePage: true })).toBe('');
  });
  it('ends at the parent when the hidden element itself is left open', () => {
    expect(stripHiddenHtml('<section><div hidden>x</section><p>kept</p>')).toBe('<section></section><p>kept</p>');
  });
  it('leaves text without hidden elements byte for byte the same', () => {
    const s = 'if (a < b && c > d) {} <p class="x">it\'s "fine"</p> <!-- <p hidden> --> ![a](b.png)';
    expect(stripHiddenHtml(s)).toBe(s);
  });
  it('handles thousands of unclosed openers', () => {
    const t = Date.now();
    expect(reaches('<b hidden>'.repeat(1500) + `<p>${M}</p>`, 'raw')).toBe(true);
    expect(Date.now() - t).toBeLessThan(5000);
  });
  it('inline style overrides a stylesheet rule', () => {
    expect(reaches(`<style>.n{display:none}</style><p class="n" style="display:block">${M}</p>`, 'browse')).toBe(true);
    expect(hidesText({ color: '#ffffff', background: 'white' })).toBe(true);
    expect(hidesText({ color: 'rgb(0,0,0)', background: 'white' })).toBe(false);
  });
});
