/**
 * The rank number (zero-based) a row shows while another row is being dragged:
 * the dragged row shows where it would land, rows it passes shift by one.
 * Outside a drag (`active` or `over` is -1) every row shows its own index.
 */
export function projectedIndex(
  index: number,
  active: number,
  over: number,
): number {
  if (active < 0 || over < 0 || active === over) return index;
  if (index === active) return over;
  if (active < over && index > active && index <= over) return index - 1;
  if (active > over && index >= over && index < active) return index + 1;
  return index;
}
