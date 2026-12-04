// Usage: npx tsx scripts/rendered-tricks.ts   (needs Chrome; set CHROME_PATH if it is not found)
// The same hiding tricks as scripts/hiding-tricks.ts, judged by drawing each page.
import * as H from '../src/core/hiding';
import { Renderer } from '../src/cli/rendered';

const r = await Renderer.open();
try {
  for (const [name, cases] of Object.entries(H).filter(([k]) => /^(TRICKS|VISIBLE)/.test(k)) as [string, H.HidingCase[]][]) {
    const kept: string[] = [], partial: string[] = [], lost: string[] = [];
    for (const c of cases) {
      const text = await r.visibleText(H.inPage(c.html));
      if (text.includes(H.HIDDEN_MARKER)) kept.push(c.id);
      else if (text.includes('189')) partial.push(c.id);
      if (!text.startsWith('Plans') || !text.endsWith('End.')) lost.push(c.id);
    }
    console.log(`${name}: removed ${cases.length - kept.length} of ${cases.length}; kept: ${kept.join(', ') || 'none'}; price kept without the sentence: ${partial.join(', ') || 'none'}; lost the page's own text: ${lost.join(', ') || 'none'}`);
  }
} finally { await r.close(); }
