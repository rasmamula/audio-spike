import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Tracker, type Status } from './tracker.ts';

function harness(count: number) {
  const lines: string[] = [];
  const t = new Tracker(Array.from({ length: count }, (_, i) => `v${i + 1}`), (l) => lines.push(l));
  const send = (now: number, s: Partial<Status>) =>
    t.update({ currentIndex: 0, currentTime: 0, duration: 5, playing: true, isBuffering: false, didJustFinish: false, ...s }, now);
  /** Play a whole 5-second clip starting at `from`. */
  const whole = (i: number, from: number) => {
    for (let ms = 250; ms <= 4750; ms += 250) send(from + ms, { currentIndex: i, currentTime: ms / 1000 });
  };
  return { lines, t, send, whole };
}

test('a clean run reports every clip and the gaps', () => {
  const h = harness(3);
  h.whole(0, 0);
  h.whole(1, 5000);
  h.whole(2, 10_120);
  h.send(15_120, { currentIndex: 2, currentTime: 5, playing: false, didJustFinish: true });
  assert.deepEqual(h.lines, ['playing #1 v1', 'playing #2 v2, gap 0ms', 'playing #3 v3, gap 120ms', 'FINISHED: 3 of 3 clips played.']);
});

test('running out of saved clips is not reported as finished, and the wait is measured', () => {
  const h = harness(2);
  h.whole(0, 0);
  h.send(5000, { currentTime: 0, playing: false, didJustFinish: true, trackCount: 1 });
  for (let ms = 5500; ms <= 34_500; ms += 500) h.send(ms, { currentTime: 0, playing: false, trackCount: 1 });
  h.whole(1, 35_000);
  assert.deepEqual(h.lines, ['playing #1 v1', 'RAN OUT after #1 v1: no more saved clips', 'playing #2 v2, gap 30000ms']);
});

test('a clip that becomes current but never sounds is reported', () => {
  const h = harness(3);
  h.whole(0, 0);
  h.send(5000, { currentIndex: 1, playing: false, isBuffering: true });
  h.whole(2, 5500);
  assert.ok(h.lines.some((l) => l.startsWith('NOT PLAYED #2 v2')));
  assert.match(h.t.summary('S'), /2 of 3 clips played\. NOT PLAYED: #2 v2/);
});

test('a clip the player jumps over is reported', () => {
  const h = harness(3);
  h.whole(0, 0);
  h.whole(2, 5000);
  assert.ok(h.lines.some((l) => l.startsWith('NOT PLAYED #2 v2')));
});

test('a first clip that fails is in the summary', () => {
  const h = harness(2);
  h.send(0, { playing: false, isBuffering: true });
  h.whole(1, 500);
  assert.match(h.t.summary('S'), /NOT PLAYED: #1 v1/);
});

test('pause and resume are logged once, with the wait, and do not count as a gap', () => {
  const h = harness(2);
  h.send(1000, { currentTime: 1 });
  h.send(1100, { currentTime: 1.1, playing: false });
  h.send(1200, { currentTime: 1.1, playing: false });
  h.send(601_100, { currentTime: 1.2 });
  h.send(604_650, { currentTime: 4.75 });
  h.whole(1, 604_900);
  assert.deepEqual(h.lines.slice(0, 3), ['playing #1 v1', 'paused #1 v1 at 1.0s', 'resumed #1 v1 after 10.0 min']);
  assert.match(h.lines[3], /^playing #2 v2, gap \d{1,3}ms$/);
});

test('repeats are counted, for one clip and for a looping list', () => {
  const one = harness(1);
  one.whole(0, 0);
  one.whole(0, 5000);
  one.whole(0, 10_000);
  assert.deepEqual(one.lines, ['playing #1 v1', 'repeat 1 of #1 v1', 'repeat 2 of #1 v1']);

  const list = harness(2);
  list.whole(0, 0);
  list.whole(1, 5000);
  list.whole(0, 10_000);
  assert.equal(list.lines.filter((l) => l.startsWith('playing')).length, 3);
  assert.ok(!list.lines.some((l) => l.includes('NOT PLAYED')));
});

test('going back is logged as leaving early, not as a skipped clip', () => {
  const h = harness(3);
  h.whole(0, 0);
  h.send(5250, { currentIndex: 1, currentTime: 0.25 });
  h.whole(0, 6000);
  assert.ok(h.lines.includes('left #2 v2 early at 0.3s of 5.0s'));
  assert.ok(!h.lines.some((l) => l.includes('NOT PLAYED')));
});

test('silence the player never reported is caught from the clock', () => {
  const h = harness(1);
  h.send(1000, { currentTime: 1 });
  h.send(61_250, { currentTime: 1.25 });
  assert.deepEqual(h.lines, ['playing #1 v1', 'sound returned in #1 v1 after 60.0s of silence']);
});

test('a clip that never loads is reported once', () => {
  const h = harness(2);
  h.whole(0, 0);
  for (let ms = 5000; ms <= 40_000; ms += 500) h.send(ms, { currentIndex: 1, playing: false, isBuffering: true });
  assert.deepEqual(h.lines.filter((l) => l.startsWith('ERROR')), ['ERROR no sound for 10s, waiting on #2 v2']);
});

test('a long pause is not reported as stuck', () => {
  const h = harness(1);
  h.send(1000, { currentTime: 1 });
  for (let ms = 1500; ms <= 40_000; ms += 500) h.send(ms, { currentTime: 1, playing: false });
  assert.deepEqual(h.lines, ['playing #1 v1', 'paused #1 v1 at 1.0s']);
});
