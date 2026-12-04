// Usage: npx tsx scripts/hiding-tricks.ts
import * as H from '../src/core/hiding';
for (const how of ['browse', 'raw'] as const) for (const [name, cases] of Object.entries(H).filter(([k]) => /^(TRICKS|VISIBLE)/.test(k)) as [string, H.HidingCase[]][]) {
  const r = H.hidingReport(cases, how);
  console.log(`${how} ${name}: removed ${r.removed.length} of ${cases.length}; kept: ${r.kept.join(', ') || 'none'}`);
}
