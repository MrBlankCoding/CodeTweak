import { describe, expect, it } from 'vitest';
import { collapseUnchanged, diffLines } from '../../src/shared/utils/lineDiff.js';

const compact = (rows) =>
  rows.map((row) => ({ added: '+', removed: '-', same: ' ' })[row.type] + row.text);
const side = (rows, other) =>
  rows
    .filter((row) => row.type !== other)
    .map((row) => row.text)
    .join('\n');

describe('diffLines', () => {
  it('finds minimal line changes with line numbers', () => {
    const rows = diffLines('a\nb\nc\nd', 'a\nc\nx\nd');
    expect(compact(rows)).toEqual([' a', '-b', ' c', '+x', ' d']);
    expect(rows[1]).toEqual({ type: 'removed', oldLine: 2, newLine: null, text: 'b' });
    expect(rows[4]).toEqual({ type: 'same', oldLine: 4, newLine: 4, text: 'd' });
  });

  it('always reproduces both versions', () => {
    let seed = 7;
    const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
    const text = () => Array.from({ length: random(30) }, () => 'abcd'[random(4)]).join('\n');
    for (let i = 0; i < 500; i++) {
      const [before, after] = [text(), text()];
      const rows = diffLines(before, after);
      expect(side(rows, 'added')).toBe(before);
      expect(side(rows, 'removed')).toBe(after);
    }
  });

  it('stays correct when the versions have little in common', () => {
    const make = (name) => Array.from({ length: 5000 }, (_, i) => `${name}${i}`).join('\n');
    const [before, after] = [make('a'), make('b')];
    const rows = diffLines(before, after);
    expect(side(rows, 'added')).toBe(before);
    expect(side(rows, 'removed')).toBe(after);
  });

  it('collapses unchanged lines away from changes', () => {
    const lines = Array.from({ length: 20 }, (_, i) => `l${i}`);
    const rows = diffLines(
      lines.join('\n'),
      [...lines.slice(0, 10), 'new', ...lines.slice(10)].join('\n')
    );
    const collapsed = collapseUnchanged(rows, 2);
    expect(collapsed[0]).toEqual({ type: 'skipped', count: 8 });
    expect(collapsed).toHaveLength(7);
    expect(collapsed.at(-1)).toEqual({ type: 'skipped', count: 8 });
  });
});
