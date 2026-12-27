/** A small buzz, where the device supports it (Android; not iOS Safari). */
export function buzz(ms: number | number[]) {
  navigator.vibrate?.(ms);
}
