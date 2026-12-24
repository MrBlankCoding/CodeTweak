const MAX_EDITS = 2000;

const splitLines = (text) => String(text ?? '').split(/\r\n|\r|\n/);

function matchLines(a, b, oldStart, oldEnd, newStart, newEnd) {
  const n = oldEnd - oldStart;
  const m = newEnd - newStart;
  const max = Math.min(n + m, MAX_EDITS);
  const furthest = new Int32Array(2 * max + 3);
  const at = (k) => k + max + 1;
  const trace = [];

  for (let d = 0; d <= max; d++) {
    trace.push(furthest.slice(at(-d) - 1, at(d) + 2));
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && furthest[at(k - 1)] < furthest[at(k + 1)]);
      let x = down ? furthest[at(k + 1)] : furthest[at(k - 1)] + 1;
      while (x < n && x - k < m && a[oldStart + x] === b[newStart + x - k]) x++;
      furthest[at(k)] = x;
      if (x >= n && x - k >= m) return backtrack(trace, n, m, oldStart, newStart);
    }
  }
  return null;
}

function backtrack(trace, n, m, oldStart, newStart) {
  const pairs = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const before = (k) => trace[d][k + d + 1];
    const k = x - y;
    const down = k === -d || (k !== d && before(k - 1) < before(k + 1));
    const prevK = down ? k + 1 : k - 1;
    const prevX = d === 0 ? 0 : before(prevK);
    const prevY = d === 0 ? 0 : prevX - prevK;
    while (x > prevX && y > prevY) pairs.push([oldStart + --x, newStart + --y]);
    x = prevX;
    y = prevY;
  }
  return pairs.reverse();
}

export function diffLines(oldText, newText) {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let oldEnd = a.length;
  let newEnd = b.length;
  while (oldEnd > start && newEnd > start && a[oldEnd - 1] === b[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }

  const rows = [];
  let i = 0;
  let j = 0;
  const advanceTo = (oldIndex, newIndex) => {
    while (i < oldIndex)
      rows.push({ type: 'removed', oldLine: i + 1, newLine: null, text: a[i++] });
    while (j < newIndex) rows.push({ type: 'added', oldLine: null, newLine: j + 1, text: b[j++] });
  };
  const same = () => {
    rows.push({ type: 'same', oldLine: i + 1, newLine: j + 1, text: a[i] });
    i++;
    j++;
  };

  while (i < start) same();
  for (const [x, y] of matchLines(a, b, start, oldEnd, start, newEnd) || []) {
    advanceTo(x, y);
    same();
  }
  advanceTo(oldEnd, newEnd);
  while (i < a.length) same();
  return rows;
}

export function collapseUnchanged(rows, context = 3) {
  const keep = new Uint8Array(rows.length);
  rows.forEach((row, index) => {
    if (row.type === 'same') return;
    keep.fill(1, Math.max(0, index - context), index + context + 1);
  });
  const result = [];
  rows.forEach((row, index) => {
    const last = result.at(-1);
    if (keep[index]) result.push(row);
    else if (last?.type === 'skipped') last.count++;
    else result.push({ type: 'skipped', count: 1 });
  });
  return result;
}
