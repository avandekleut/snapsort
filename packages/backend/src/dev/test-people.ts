import {
  answer,
  estimateQuestions,
  isDone,
  question,
  rankingStateSchema,
  shuffle,
  start,
  validateRankingState,
  type RankingState,
  type SortState,
} from 'shared';

/** Small seeded generator (mulberry32), so a batch is reproducible. */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type TestPersonKind =
  'finished' | 'partway' | 'not_started' | 'not_interested';

/** The batch: mixed states, in this order. */
export const BATCH: readonly TestPersonKind[] = [
  'finished',
  'finished',
  'finished',
  'partway',
  'partway',
  'partway',
  'not_started',
  'not_interested',
];

/** Roughly normal noise (sum of uniforms). */
const noise = (random: () => number) =>
  (random() + random() + random() + random() - 2) * 0.9;

/** Answers questions as this person's tastes would, up to `maxAnswers`, never finishing. */
function answerPartly(
  sort: SortState,
  taste: ReadonlyMap<string, number>,
  maxAnswers: number,
  stopBeforeDone: boolean,
): SortState {
  let n = 0;
  for (let q = question(sort); q && n < maxAnswers; q = question(sort), n++) {
    const next = answer(
      sort,
      taste.get(q.current)! >= taste.get(q.opponent)! ? 'current' : 'opponent',
    );
    if (stopBeforeDone && isDone(next)) break;
    sort = next;
  }
  return sort;
}

const base = (sort: SortState): RankingState => ({
  sort,
  notInterested: [],
  triage: null,
  sidebar: null,
  choice: 'all',
  milestones: [],
  again: null,
  lastAgain: null,
});

/**
 * A made-up person's ranking state, built by answering with the real
 * insertion functions. `popularity` is the list's hidden score per item; each
 * person adds their own noise, so tastes correlate but differ.
 */
export function makeTestState(
  kind: TestPersonKind,
  itemIds: readonly string[],
  popularity: ReadonlyMap<string, number>,
  narrowDown: boolean,
  random: () => number,
  partwayIndex = 0,
): RankingState | null {
  if (kind === 'not_started') return null;
  const taste = new Map(
    itemIds.map((id) => [id, popularity.get(id)! + noise(random)]),
  );
  const byTaste = [...itemIds].sort((a, b) => taste.get(a)! - taste.get(b)!);
  const outCount = (share: number) =>
    itemIds.length >= 4 ? Math.max(1, Math.round(itemIds.length * share)) : 0;
  const out = (share: number) => new Set(byTaste.slice(0, outCount(share)));

  let state: RankingState;
  if (kind === 'finished') {
    const thrown = narrowDown ? out(0.1) : new Set<string>();
    const kept = itemIds.filter((id) => !thrown.has(id));
    state = {
      ...base(answerPartly(start(kept, random), taste, Infinity, false)),
      notInterested: [...thrown],
      choice: narrowDown ? 'narrow' : 'all',
    };
  } else if (kind === 'not_interested') {
    const thrown = out(0.2);
    const kept = itemIds.filter((id) => !thrown.has(id));
    state = {
      ...base(answerPartly(start(kept, random), taste, Infinity, false)),
      notInterested: [...thrown],
    };
  } else if (narrowDown && partwayIndex === 0) {
    // Partway through the swiping pass.
    const order = shuffle(itemIds, random);
    const swiped = Math.floor(order.length * 0.4);
    const thrown = out(0.12);
    const log = order.slice(0, swiped).map((id) => ({
      id,
      keep: !thrown.has(id),
    }));
    state = {
      ...base(start([], random)),
      notInterested: log.filter((l) => !l.keep).map((l) => l.id),
      triage: {
        queue: order.slice(swiped),
        kept: log.filter((l) => l.keep).map((l) => l.id),
        log,
      },
      choice: 'narrow',
    };
  } else {
    // Partway through the comparisons (after the pass, if the list has one).
    const thrown = narrowDown ? out(0.1) : new Set<string>();
    const kept = itemIds.filter((id) => !thrown.has(id));
    const target = Math.floor(
      estimateQuestions(kept.length) * (0.3 + 0.3 * random()),
    );
    state = {
      ...base(answerPartly(start(kept, random), taste, target, true)),
      notInterested: [...thrown],
      choice: narrowDown ? 'narrow' : 'all',
    };
  }

  const problem = validateRankingState(state, new Set(itemIds));
  if (problem) throw new Error(`Made-up ranking is invalid: ${problem}`);
  return rankingStateSchema.parse(state);
}

/** The list's hidden popularity score per item (seeded). */
export function popularityOf(
  itemIds: readonly string[],
  random: () => number,
): Map<string, number> {
  return new Map(itemIds.map((id) => [id, noise(random) * 1.5]));
}
