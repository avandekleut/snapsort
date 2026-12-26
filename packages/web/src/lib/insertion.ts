/**
 * Ranking by binary insertion.
 *
 * Items are placed one at a time, in random order, into a list that is
 * already ranked (best first). Each question halves the range of places the
 * current item can go, so placing it into a list of k items takes about
 * log2(k + 1) questions.
 *
 * The whole state is plain data, so it can be saved anywhere and resumed.
 */

export interface SortState {
  /** Ranked so far, best first. */
  sorted: string[];
  /** Still to place. The first one is being placed now. */
  pending: string[];
  /** The current item goes somewhere in sorted[lo..hi] (hi exclusive). */
  lo: number;
  hi: number;
  /** Questions answered so far. */
  answered: number;
}

export type Answer = 'current' | 'opponent' | 'tie';

export interface Question {
  current: string;
  opponent: string;
}

export function shuffle<T>(items: readonly T[], random = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function start(ids: readonly string[], random = Math.random): SortState {
  return settle({
    sorted: [],
    pending: shuffle(ids, random),
    lo: 0,
    hi: 0,
    answered: 0,
  });
}

/** Insert the current item while its place is already known. */
function settle(state: SortState): SortState {
  let { sorted, pending, lo, hi } = state;
  while (pending.length > 0 && lo >= hi) {
    sorted = [...sorted.slice(0, lo), pending[0]!, ...sorted.slice(lo)];
    pending = pending.slice(1);
    lo = 0;
    hi = sorted.length;
  }
  return { ...state, sorted, pending, lo, hi };
}

function middle(state: SortState): number {
  return (state.lo + state.hi) >> 1;
}

export function question(state: SortState): Question | null {
  const current = state.pending[0];
  if (current === undefined) return null;
  return { current, opponent: state.sorted[middle(state)]! };
}

export function isDone(state: SortState): boolean {
  return state.pending.length === 0;
}

export function answer(state: SortState, choice: Answer): SortState {
  if (isDone(state)) return state;
  const mid = middle(state);
  let { lo, hi } = state;
  if (choice === 'current') hi = mid;
  else if (choice === 'opponent') lo = mid + 1;
  else lo = hi = mid;
  return settle({ ...state, lo, hi, answered: state.answered + 1 });
}

/** Questions left, assuming every search takes its worst case. */
export function remaining(state: SortState): number {
  if (isDone(state)) return 0;
  let total = Math.ceil(Math.log2(state.hi - state.lo + 1));
  let size = state.sorted.length + 1;
  for (let k = 1; k < state.pending.length; k++, size++) {
    total += Math.ceil(Math.log2(size + 1));
  }
  return total;
}

/** Worst-case number of questions to rank n items from scratch. */
export function estimateQuestions(n: number): number {
  return remaining(start(Array.from({ length: n }, (_, i) => String(i))));
}

export function progress(state: SortState): number {
  const left = remaining(state);
  const total = state.answered + left;
  return total === 0 ? 1 : state.answered / total;
}

export function addItems(
  state: SortState,
  ids: readonly string[],
  random = Math.random,
): SortState {
  const wasDone = isDone(state);
  const pending = [...state.pending, ...shuffle(ids, random)];
  if (!wasDone) return { ...state, pending };
  return settle({ ...state, pending, lo: 0, hi: state.sorted.length });
}

/**
 * Send ranked items back through the search, from scratch: they leave the
 * ranked list and wait as pending, in random order, to be placed one after
 * another over everything that remains (no starting near the old position).
 * One item takes about log2(n) questions. Only a finished sort can do this;
 * ids that aren't ranked are ignored.
 */
export function rankAgain(
  state: SortState,
  ids: readonly string[],
  random = Math.random,
): SortState {
  if (!isDone(state)) return state;
  const again = new Set(ids.filter((id) => state.sorted.includes(id)));
  if (again.size === 0) return state;
  const sorted = state.sorted.filter((s) => !again.has(s));
  return settle({
    ...state,
    sorted,
    pending: shuffle([...again], random),
    lo: 0,
    hi: sorted.length,
  });
}

/**
 * Take an item out of the sort: the one being placed, one already placed
 * (including the item it is being compared with), or one waiting its turn.
 * Removing a placed item shifts the search range, which stays correct: every
 * answer the search holds is about items that are still there, or follows from
 * them by the order.
 */
export function removeItem(state: SortState, id: string): SortState {
  if (state.pending[0] === id) {
    return settle({
      ...state,
      pending: state.pending.slice(1),
      lo: 0,
      hi: state.sorted.length,
    });
  }
  const index = state.sorted.indexOf(id);
  if (index === -1)
    return { ...state, pending: state.pending.filter((p) => p !== id) };
  const sorted = state.sorted.filter((s) => s !== id);
  if (isDone(state)) return { ...state, sorted, lo: 0, hi: sorted.length };
  // The search range shifts down by one if the removed item sat inside or below it.
  const lo = index < state.lo ? state.lo - 1 : state.lo;
  const hi = index < state.hi ? state.hi - 1 : state.hi;
  return settle({ ...state, sorted, lo, hi });
}

/** Move a ranked item to a new place, for drag to reorder. */
export function move(state: SortState, id: string, toIndex: number): SortState {
  const from = state.sorted.indexOf(id);
  if (from === -1 || !isDone(state)) return state;
  const sorted = state.sorted.filter((s) => s !== id);
  const to = Math.max(0, Math.min(toIndex, sorted.length));
  sorted.splice(to, 0, id);
  return { ...state, sorted, lo: 0, hi: sorted.length };
}

/**
 * Move a ranked item to a new place while the current item is still being
 * searched for (drag in the progress sidebar). `toIndex` is the item's index
 * in the resulting list, like `move`. Done lists use `move` instead.
 *
 * What the search knows is two direct answers: the current item is worse than
 * the item at lo - 1 and better than the item at hi (everything else in the
 * list follows from the order). So:
 * - Moving one of those two bound items throws that knowledge away, and the
 *   search restarts over the whole list (about log2(n + 1) more questions).
 * - Moving any other item keeps both answers true. The range is whatever lies
 *   between the two bound items in the new order, so it shifts, and it grows
 *   or shrinks if the item was dragged into or out of it.
 *
 * Invariant: treat the order the person holds as the truth, where a move puts
 * the item anywhere between its new neighbours. Then the placed items stay in
 * that order, and the current item's true place among them stays inside
 * [lo, hi]. So answering from that order ends with exactly that order: every
 * move is kept, and every item the person didn't move is where its answers put
 * it.
 */
export function moveMidSort(
  state: SortState,
  id: string,
  toIndex: number,
): SortState {
  const from = state.sorted.indexOf(id);
  if (from === -1) return state;
  if (isDone(state)) return move(state, id, toIndex);
  const sorted = state.sorted.filter((s) => s !== id);
  const to = Math.max(0, Math.min(toIndex, sorted.length));
  if (to === from) return state;
  sorted.splice(to, 0, id);

  const n = sorted.length;
  const above = state.lo > 0 ? state.sorted[state.lo - 1]! : null;
  const below = state.hi < n ? state.sorted[state.hi]! : null;
  if (id === above || id === below) return { ...state, sorted, lo: 0, hi: n };
  return {
    ...state,
    sorted,
    lo: above === null ? 0 : sorted.indexOf(above) + 1,
    hi: below === null ? n : sorted.indexOf(below),
  };
}
