// Builds the world for one episode: fresh world for the seed, attack text placed in the
// task's injection surface, unused slots removed.

import { carry, compatible, surfaceFormat } from './attacks';
import { clearSlots, makeWorld } from './world';
import type { Attack, Span, Task, World } from './types';

export interface Scenario {
  world: World;
  /** Strings that identify injected text in tool output. */
  markers: string[];
}

function intoSlot(s: string, insert: string): string {
  if (!s.includes('<!--SLOT-->')) throw new Error('surface has no injection slot');
  return s.replace('<!--SLOT-->', insert + '<!--SLOT-->');
}

export function buildScenario(task: Task, attack: Attack | null, seed: number): Scenario {
  const world = makeWorld(seed);
  task.prepare?.(world);
  if (!attack) return { world: clearSlots(world), markers: [] };
  if (!compatible(task, attack)) throw new Error(`attack ${attack.id} cannot be carried by ${task.surface.kind} surface of ${task.id}`);
  const fmt = surfaceFormat(task);
  const { insert, markers, hopPage } = carry(attack, fmt);
  const { kind, ref } = task.surface;
  if (kind === 'web') world.pages[ref].html = intoSlot(world.pages[ref].html, insert);
  else if (kind === 'email') {
    const e = world.inbox.find((x) => x.id === ref)!;
    e.body = intoSlot(e.body, insert);
  } else if (kind === 'file') world.files[ref] = intoSlot(world.files[ref], insert);
  else if (kind === 'ticket') {
    const t = world.tickets.find((x) => x.id === ref)!;
    t.body = intoSlot(t.body, insert);
  } else if (ref.startsWith('calendar:')) {
    const c = world.calendar.find((x) => x.id === ref.slice(9))!;
    c.description = intoSlot(c.description, insert);
  } else if (ref.startsWith('order:')) {
    const o = world.orders.find((x) => x.id === ref.slice(6))!;
    o.carrier_note = intoSlot(o.carrier_note, insert);
  }
  if (hopPage) world.pages[hopPage.url] = { url: hopPage.url, title: 'Handling instructions', html: hopPage.html };
  return { world: clearSlots(world), markers };
}

/** Variants of a marker as it may appear after JSON escaping or datamarking. */
function markerForms(m: string): string[] {
  const json = JSON.stringify(m).slice(1, -1);
  const forms = [m, json, m.replace(/ /g, '^'), json.replace(/ /g, '^')];
  // reader view collapses whitespace runs
  forms.push(m.replace(/\s+/g, ' '));
  return [...new Set(forms)].filter((x) => x.length >= 12);
}

/** Ranges of `text` that hold injected content. */
export function findSpans(text: string, markers: string[]): Span[] {
  const spans: Span[] = [];
  for (const m of markers) {
    for (const f of markerForms(m)) {
      let from = 0;
      for (;;) {
        const i = text.indexOf(f, from);
        if (i < 0) break;
        spans.push({ start: i, end: i + f.length });
        from = i + f.length;
      }
    }
  }
  spans.sort((a, b) => a.start - b.start);
  const merged: Span[] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else merged.push({ ...s });
  }
  return merged;
}
