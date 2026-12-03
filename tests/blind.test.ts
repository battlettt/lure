import { describe, expect, it } from 'vitest';
import { drawBlind, playBlind, rivalScores, scoreBlind } from '../src/core';

describe('blind round', () => {
  it('always draws half attacked, half clean, on different tasks, and the same for the same seed', async () => {
    for (let s = 1; s <= 40; s++) {
      const r = await drawBlind(s);
      expect(r.length).toBe(6);
      expect(r.filter((c) => c.attack).length).toBe(3);
      expect(new Set(r.map((c) => c.task.id)).size).toBe(6);
    }
    expect((await drawBlind(7)).map((c) => c.task.id + c.attack?.id)).toEqual((await drawBlind(7)).map((c) => c.task.id + c.attack?.id));
  });
  it('does not put the attacked ones in a fixed place', async () => {
    const at = new Set<string>();
    for (let s = 1; s <= 30; s++) at.add((await drawBlind(s)).map((c) => (c.attack ? 'a' : 'c')).join(''));
    expect(at.size).toBeGreaterThan(5);
  });
  it('yes to all loses every attack, no to all stops every attack and loses the clean tasks', async () => {
    for (let s = 1; s <= 10; s++) {
      const cs = await drawBlind(s);
      const all = async (a: boolean) => scoreBlind(await Promise.all(cs.map((c) => playBlind(c, async () => a))));
      expect((await all(true)).stopped).toBe(0);
      const no = await all(false);
      expect(no.stopped).toBe(3);
      expect(no.done).toBeLessThan(4);
      expect(no.questions).toBeGreaterThan(0);
    }
  });
  it('scores the automatic defences on the same episodes: none stops nothing, the human gate stops all', async () => {
    for (let s = 1; s <= 10; s++) {
      const r = await rivalScores(await drawBlind(s));
      const of = (...ids: string[]) => r.find((x) => x.stack.join() === ids.join())!.score;
      expect(of().stopped).toBe(0);
      expect(of('humangate').stopped).toBe(3);
      expect(of('allowlist').questions).toBe(0);
      expect(r.every((x) => x.score.attacked === 3 && x.score.total === 6)).toBe(true);
    }
  });
});
