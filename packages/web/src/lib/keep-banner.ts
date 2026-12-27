/** Own key, separate from the "Keep your lists" card's: dismissing one leaves the other. */
export const KEEP_BANNER_KEY = 'snapsort.keep-banner-dismissed';

/** Guests with this many lists or more get the "only on this device" line. */
export const KEEP_BANNER_MIN_LISTS = 3;

export const showKeepBanner = (s: {
  hasEmail: boolean;
  ownCount: number;
  dismissed: boolean;
}) => !s.hasEmail && s.ownCount >= KEEP_BANNER_MIN_LISTS && !s.dismissed;
