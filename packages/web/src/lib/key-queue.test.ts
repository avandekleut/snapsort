import { describe, expect, it } from 'vitest';
import { KeyQueue } from './key-queue';

function setup() {
  let position = 'p0';
  let time = 0;
  const handled: string[] = [];
  const pending: (() => void)[] = [];
  const queue = new KeyQueue<string>(
    (e) => handled.push(e),
    () => position,
    (fn) => pending.push(fn),
    () => time,
  );
  return {
    queue,
    handled,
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
});
