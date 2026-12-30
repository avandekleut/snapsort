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
  /** An address (its hash) that bounced or complained: never emailed again. */
  suppressed: (addressHash: string) => ({
    PK: `SUPPRESS#${addressHash}`,
    SK: 'SUPPRESS',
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
  member: (listId: string, userId: string) => ({
    PK: `LIST#${listId}`,
    SK: `MEMBER#${userId}`,
  }),
  /** Why someone is no longer in a list: removed by the owner, or left. */
  gone: (listId: string, userId: string) => ({
    PK: `LIST#${listId}`,
    SK: `GONE#${userId}`,
  }),
  /** The latest draft run: small facts and the pointer to its data. */
  result: (listId: string) => ({ PK: `LIST#${listId}`, SK: 'RESULT' }),
  /** A chunk of a run's data (`kind` a: the result, s: the rankings it used). */
  resultData: (listId: string, runId: string, kind: string, n: number) => ({
    PK: `LIST#${listId}`,
    SK: `RESULTDATA#${runId}#${kind}#${String(n).padStart(4, '0')}`,
  }),
  inviteLink: (listId: string, linkId: string) => ({
    PK: `LIST#${listId}`,
    SK: `INVITE#${linkId}`,
  }),
  /** One per invited address (the key is a hash, so addresses stay out of keys). */
  emailInvite: (listId: string, addressHash: string) => ({
    PK: `LIST#${listId}`,
    SK: `EMAILINV#${addressHash}`,
  }),
  /** Finds the pending invites to an address (its hash) across lists. */
  addressInvite: (addressHash: string, listId: string) => ({
    PK: `INVADDR#${addressHash}`,
    SK: `LIST#${listId}`,
  }),
  addressInvitePartition: (addressHash: string) => `INVADDR#${addressHash}`,
};

export const prefix = {
  item: 'ITEM#',
  ranking: 'RANK#',
  list: 'LIST#',
  member: 'MEMBER#',
  gone: 'GONE#',
  inviteLink: 'INVITE#',
  emailInvite: 'EMAILINV#',
};

/** GSI1 keys of a List item: the owner's lists. */
export function listIndexKeys(ownerId: string, listId: string) {
  return { GSI1PK: `USER#${ownerId}`, GSI1SK: `LIST#${listId}` };
}

/** GSI1 keys of a Ranking item: the lists a person has ranked. */
export function rankingIndexKeys(userId: string, listId: string) {
  return { GSI1PK: `USER#${userId}`, GSI1SK: `RANK#${listId}` };
}

/** GSI1 keys of a Member item: the lists a person was invited to. */
export function memberIndexKeys(userId: string, listId: string) {
  return { GSI1PK: `USER#${userId}`, GSI1SK: `MEMBER#${listId}` };
}

/** GSI1 keys of a Gone item: finds a person's records when their accounts merge or are deleted. */
export function goneIndexKeys(userId: string, listId: string) {
  return { GSI1PK: `USER#${userId}`, GSI1SK: `GONE#${listId}` };
}

/** GSI1 keys of an invite (link or email): finds the list from a token's hash. */
export function inviteIndexKeys(tokenHash: string) {
  return { GSI1PK: `JOIN#${tokenHash}`, GSI1SK: 'JOIN' };
}
