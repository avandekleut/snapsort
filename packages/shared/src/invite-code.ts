/**
 * Invite codes: 10 characters, shown as `xxxxx-xxxxx`, from lowercase letters
 * and digits without lookalikes (no l, 1, o, 0). 32 characters, so 50 bits.
 * Invites made before this have long base64url tokens, which are
 * case-sensitive and must be left exactly as they are.
 */
export const INVITE_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
export const INVITE_CODE_LENGTH = 10;

const CODE = new RegExp(`^[${INVITE_ALPHABET}]{${INVITE_CODE_LENGTH}}$`);

/**
 * The form of an invite code that is stored and looked up: lowercase, without
 * dashes or spaces. Anything that doesn't then look like a code (an old token,
 * a typo) comes back unchanged.
 */
export function normalizeInviteCode(input: string): string {
  const bare = input.replace(/[-\s]/g, '').toLowerCase();
  return CODE.test(bare) ? bare : input;
}

/** A code as people see it (`xxxxx-xxxxx`); old tokens as they are. */
export function formatInviteCode(token: string): string {
  return CODE.test(token) ? `${token.slice(0, 5)}-${token.slice(5)}` : token;
}

/** The path of an invite link, after the app's origin. */
export const invitePath = (token: string) => `/j/${formatInviteCode(token)}`;
