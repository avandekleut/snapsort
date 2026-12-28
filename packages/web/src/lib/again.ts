/** The progress line for a "rank again" run, instead of the overall bar. */
export function againText(
  labels: readonly string[],
  questions: number,
): string {
  const what = labels.length === 1 ? labels[0] : String(labels.length);
  const n = `${questions} question${questions === 1 ? '' : 's'}`;
  return `Ranking ${what} again: about ${n}`;
}
