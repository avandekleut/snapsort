/**
 * Invite codes: 10 characters, shown as `xxxxx-xxxxx`, from lowercase letters
 * and digits without lookalikes (no l, 1, o, 0). 32 characters, so 50 bits.
 */
export const INVITE_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
export const INVITE_CODE_LENGTH = 10;

/**
 * The form of an invite code that is stored and looked up: lowercase, without
 * dashes or spaces, however it was typed.
 */
export const normalizeInviteCode = (input: string): string =>
  input.replace(/[-\s]/g, '').toLowerCase();

/** A code as people see it: `xxxxx-xxxxx`. */
export const formatInviteCode = (code: string): string =>
  `${code.slice(0, 5)}-${code.slice(5)}`;

/** The path of an invite link, after the app's origin. */
export const invitePath = (code: string) => `/j/${formatInviteCode(code)}`;
