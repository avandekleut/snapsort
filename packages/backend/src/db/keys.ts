/** The only place that knows how items are laid out in the table. */
export const keys = {
  user: (id: string) => ({ PK: `USER#${id}`, SK: 'PROFILE' }),
  email: (email: string) => ({ PK: `EMAIL#${email}`, SK: 'EMAIL' }),
  link: (hash: string) => ({ PK: `LINK#${hash}`, SK: 'LINK' }),
  /** Points from a requesting browser (hash of its binding cookie) to its latest link. */
  linkBinding: (binderHash: string) => ({
    PK: `LINKBIND#${binderHash}`,
    SK: 'LINKBIND',
  }),
  rate: (scope: string) => ({ PK: `RATE#${scope}`, SK: 'RATE' }),
  list: (id: string) => ({ PK: `LIST#${id}`, SK: 'META' }),
  listPartition: (id: string) => `LIST#${id}`,
  item: (listId: string, itemId: string) => ({
    PK: `LIST#${listId}`,
    SK: `ITEM#${itemId}`,
  }),
  ranking: (listId: string, userId: string) => ({
    PK: `LIST#${listId}`,
    SK: `RANK#${userId}`,
  }),
};

export const prefix = {
  item: 'ITEM#',
  ranking: 'RANK#',
  list: 'LIST#',
};

/** GSI1 keys of a List item: the owner's lists. */
export function listIndexKeys(ownerId: string, listId: string) {
  return { GSI1PK: `USER#${ownerId}`, GSI1SK: `LIST#${listId}` };
}

/** GSI1 keys of a Ranking item: the lists a person has ranked. */
export function rankingIndexKeys(userId: string, listId: string) {
  return { GSI1PK: `USER#${userId}`, GSI1SK: `RANK#${listId}` };
}
