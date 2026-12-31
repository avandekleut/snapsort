/** Words for the screen before ranking, in one place so they are easy to rename. */
export const narrowChoice = {
  label: 'Narrow it down first',
  hint: (n: number) =>
    `Swipe Keep or Not interested on each of the ${n}, then rank only the keepers`,
};

export const rankAllChoice = {
  label: (n: number) => `Rank all ${n}`,
  hint: (comparisons: number) => `About ${comparisons} comparisons`,
};
