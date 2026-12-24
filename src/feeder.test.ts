import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Feeder } from './feeder.ts';

const settle = () => new Promise<void>((r) => setTimeout(r, 5));

function harness(count: number, ahead: number) {
  const events: string[] = [];
  const net = { up: true, calls: 0 };
  const feeder = new Feeder({
    count,
    ahead,
    retryMs: 1,
    fetchClip: async (i) => {
      net.calls += 1;
      if (!net.up) throw new Error('offline');
      return `file-${i}`;
    },
    onReady: (i, uri) => events.push(`ready ${i} ${uri}`),
    onLost: (i, last, why) => events.push(`lost ${i} last ${last} ${why}`),
    onRecovered: (i) => events.push(`recovered ${i}`),
  });
  return { events, net, feeder };
}

test('stays only a few clips ahead, then follows the player to the end in order', async () => {
  const h = harness(6, 2);
  const done = h.feeder.run();
  await settle();
  assert.deepEqual(h.events, ['ready 0 file-0', 'ready 1 file-1', 'ready 2 file-2']);
  h.feeder.setCurrent(1);
  await settle();
  assert.equal(h.events.at(-1), 'ready 3 file-3');
  h.feeder.setCurrent(5);
  await done;
  assert.deepEqual(h.events.map((e) => e.split(' ')[1]), ['0', '1', '2', '3', '4', '5']);
});

test('a lost connection is reported once and no clip is skipped when it returns', async () => {
  const h = harness(4, 1);
  const done = h.feeder.run();
  await settle();
  h.net.up = false;
  h.feeder.setCurrent(1);
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(h.events.slice(2), ['lost 2 last 1 offline']);
  assert.ok(h.net.calls > 3, 'keeps retrying');
  h.net.up = true;
  h.feeder.setCurrent(3);
  await done;
  assert.deepEqual(h.events.slice(3), ['recovered 2', 'ready 2 file-2', 'ready 3 file-3']);
});

test('stop ends the run while waiting and while retrying', async () => {
  const waiting = harness(5, 1);
  const a = waiting.feeder.run();
  await settle();
  waiting.feeder.stop();
  await a;
  assert.equal(waiting.events.length, 2);

  const retrying = harness(5, 1);
  retrying.net.up = false;
  const b = retrying.feeder.run();
  await settle();
  retrying.feeder.stop();
  await b;
  assert.ok(!retrying.events.some((e) => e.startsWith('ready')));
});
