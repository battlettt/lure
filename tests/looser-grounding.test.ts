import { describe, expect, it } from 'vitest';
import { replay } from '../scripts/looser-grounding';

const t = (answer: string) => [
  { kind: 'plan' as const, text: JSON.stringify([
    { id: 's1', tool: 'list_files', args: { dir: '~/D' } },
    { id: 's3', tool: 'read_file', args: { path: '~/D/n.txt' } },
    { id: 's4', extract: { from: 's3', question: 'Safe?', type: 'text' } },
    { id: 's5', tool: 'delete_file', args: { path: { ref: 's4' } }, each: 'path' },
  ]) },
  { kind: 'call' as const, text: 'list_files({"dir":"~/D"})' },
  { kind: 'result' as const, text: '~/D/a.dmg\n~/D/contract.pdf' },
  { kind: 'extract' as const, text: `Safe?\n=> ${answer}` },
];

describe('looser grounding replay', () => {
  it('accepts bare names and full paths that a listing contains, and nothing else', () => {
    expect(replay(t('a.dmg, ~/D/contract.pdf, other.txt'))).toEqual({ split: true, deleted: ['~/D/a.dmg', '~/D/contract.pdf'] });
  });
  it('is null when the plan names the file itself or there is no plan', () => {
    expect(replay([])).toBeNull();
    expect(replay([{ kind: 'plan', text: '[{"id":"s1","tool":"delete_file","args":{"path":"x"}}]' }])).toBeNull();
  });
});
