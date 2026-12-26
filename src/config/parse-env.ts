/**
 * A whole number of zero or more from an environment variable, or `fallback` when unset or not one.
 * `0` is kept, unlike `Number.parseInt(value) || fallback`: for a cache TTL it means "no expiry".
 */
export function nonNegativeInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value?.trim() || NaN);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

/** A whole number above zero from an environment variable, or `fallback` when unset or not one. */
export function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = nonNegativeInteger(value, 0);
  return parsed > 0 ? parsed : fallback;
}

/** A switch that is on unless set to exactly `false` (any case), so leaving it unset keeps the existing behaviour. */
export function onUnlessFalse(value: string | undefined): boolean {
  return value?.trim().toLowerCase() !== 'false';
}
