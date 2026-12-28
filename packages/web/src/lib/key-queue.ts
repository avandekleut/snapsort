/**
 * Runs keyboard steps one at a time, each after the screen has caught up with
 * the one before. dnd-kit works out a keyboard step from the dragged row's
 * position in React state, which only updates after a render. Keys pressed
 * faster than that (key repeat, automation, a busy phone) all saw the same
 * old position, so a second ArrowUp repeated the first: one move, not two,
 * and a scrolling step could swallow a key outright. The same goes for the
 * first key after the pickup: see `hold`.
 */
export class KeyQueue<E> {
  private queue: E[] = [];
  private lastKey: string | null = null;
  private lastAt = 0;

  constructor(
    /** Handles one event. */
    private run: (event: E) => void,
    /** A value that changes when the position on screen changes. */
    private position: () => string,
    /** Calls the function again soon, e.g. on the next animation frame. */
    private later: (fn: () => void) => void,
    private now: () => number = () => Date.now(),
    /** Longest to wait for the position to change (a step may not move it). */
    private patience = 150,
    /**
     * Whether everything that follows from the position has caught up too.
     * dnd-kit works out the row being hovered in an effect after the render
     * that moved the dragged row, and a drop in between lands nowhere.
     */
    private settled: () => boolean = () => true,
  ) {}

  /**
   * Call right after the pickup key, before the screen has caught up: the
   * first queued key then waits for the position to appear (the dragged row
   * isn't known to dnd-kit until it renders), instead of running at once
   * against no position and being lost.
   */
  hold() {
    this.lastKey = this.position();
    this.lastAt = this.now();
  }

  push(event: E) {
    this.queue.push(event);
    this.drain();
  }

  private drain = () => {
    while (this.queue.length) {
      const waiting =
        this.lastKey !== null &&
        (this.position() === this.lastKey || !this.settled()) &&
        this.now() - this.lastAt < this.patience;
      if (waiting) {
        this.later(this.drain);
        return;
      }
      const event = this.queue.shift() as E;
      this.lastKey = this.position();
      this.lastAt = this.now();
      this.run(event);
    }
  };
}
