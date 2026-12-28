import { describe, expect, it } from 'vitest';
import { KeyQueue } from './key-queue';

function setup(start = 'p0') {
  let position = start;
  let settled = true;
  let time = 0;
  const handled: string[] = [];
  const pending: (() => void)[] = [];
  const queue = new KeyQueue<string>(
    (e) => handled.push(e),
    () => position,
    (fn) => pending.push(fn),
    () => time,
    150,
    () => settled,
  );
  return {
    queue,
    handled,
    settle: (on: boolean) => {
      settled = on;
      pending.splice(0).forEach((fn) => fn());
    },
    render: (p: string) => {
      position = p;
      pending.splice(0).forEach((fn) => fn());
    },
    tick: (ms: number) => {
      time += ms;
      pending.splice(0).forEach((fn) => fn());
    },
  };
}

describe('KeyQueue', () => {
  it('runs the first key at once, and holds the next until the position changes', () => {
    const t = setup();
    t.queue.push('up');
    t.queue.push('up2');
    t.queue.push('space');
    expect(t.handled).toEqual(['up']);
    t.render('p1');
    expect(t.handled).toEqual(['up', 'up2']);
    t.render('p2');
    expect(t.handled).toEqual(['up', 'up2', 'space']);
  });

  it('keeps keys in order', () => {
    const t = setup();
    ['a', 'b', 'c', 'd'].forEach((k) => t.queue.push(k));
    t.render('p1');
    t.render('p2');
    t.render('p3');
    expect(t.handled).toEqual(['a', 'b', 'c', 'd']);
  });

  it('does not wait forever for a step that moves nothing', () => {
    const t = setup();
    t.queue.push('a');
    t.queue.push('b');
    expect(t.handled).toEqual(['a']);
    t.tick(200);
    expect(t.handled).toEqual(['a', 'b']);
  });

  it('runs a key pressed after a pause straight away', () => {
    const t = setup();
    t.queue.push('a');
    t.render('p1');
    t.queue.push('b');
    expect(t.handled).toEqual(['a', 'b']);
  });

  it('after hold(), keeps the first key back until the position appears', () => {
    // Space, arrow, space in one burst: the pickup has not rendered yet.
    const t = setup('');
    t.queue.hold();
    t.queue.push('down');
    t.queue.push('drop');
    expect(t.handled).toEqual([]);
    t.render('p0');
    expect(t.handled).toEqual(['down']);
    t.render('p1');
    expect(t.handled).toEqual(['down', 'drop']);
  });

  it('after hold(), still runs the first key if the position never appears', () => {
    const t = setup('');
    t.queue.hold();
    t.queue.push('down');
    t.tick(200);
    expect(t.handled).toEqual(['down']);
  });

  it('holds a drop until what follows from the new position has settled', () => {
    const t = setup();
    t.queue.push('down');
    t.queue.push('drop');
    t.settle(false);
    t.render('p1'); // moved, but the hovered row has not caught up
    expect(t.handled).toEqual(['down']);
    t.settle(true);
    expect(t.handled).toEqual(['down', 'drop']);
  });
});
