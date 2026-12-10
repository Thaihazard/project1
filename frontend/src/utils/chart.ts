export interface DonutSegmentGeometry {
  count: number;
  exactPct: number;
  displayPct: number;
  length: number;
  dashLength: number;
  dashOffset: number;
  circumference: number;
}

/**
 * Hamilton (largest-remainder) integer rounding so displayed percentages
 * always sum to 100% whenever at least one count is positive.
 */
export function computeLargestRemainderPercents(counts: readonly number[]): number[] {
  const safe = counts.map((value) => (Number.isFinite(value) && value > 0 ? value : 0));
  const total = safe.reduce((acc, value) => acc + value, 0);
  if (total <= 0) return safe.map(() => 0);

  const exact = safe.map((value) => (value / total) * 100);
  const floors = exact.map((value) => Math.floor(value));
  let remainder = 100 - floors.reduce((acc, value) => acc + value, 0);

  const order = exact
    .map((value, index) => ({ index, frac: value - floors[index], count: safe[index] }))
    .sort((a, b) => b.frac - a.frac || b.count - a.count || a.index - b.index);

  for (let i = 0; i < order.length && remainder > 0; i += 1) {
    if (order[i].count > 0) {
      floors[order[i].index] += 1;
      remainder -= 1;
    }
  }
  return floors;
}

/**
 * Computes exact SVG <circle> stroke-dasharray / stroke-dashoffset geometry
 * assuming the circles are rotated -90deg around center so path offset 0 is 12 o'clock.
 * All dashOffsets are <= 0 so no segment is ever clipped at the origin.
 */
export function computeDonutSegments(
  counts: readonly number[],
  radius: number,
  gap = 2.5,
): DonutSegmentGeometry[] {
  const circumference = 2 * Math.PI * radius;
  const safe = counts.map((value) => (Number.isFinite(value) && value > 0 ? value : 0));
  const total = safe.reduce((acc, value) => acc + value, 0);
  const displayPcts = computeLargestRemainderPercents(safe);
  const activeCount = safe.filter((value) => value > 0).length;
  const effectiveGap = activeCount > 1 ? gap : 0;

  let acc = 0;
  return safe.map((count, idx) => {
    if (total <= 0 || count <= 0) {
      return {
        count,
        exactPct: 0,
        displayPct: displayPcts[idx] ?? 0,
        length: 0,
        dashLength: 0,
        dashOffset: acc === 0 ? 0 : -acc,
        circumference,
      };
    }

    const ratio = count / total;
    const length = ratio * circumference;
    const dashLength = Math.max(0, length - effectiveGap);
    const dashOffset = acc === 0 ? 0 : -acc;
    acc += length;

    return {
      count,
      exactPct: ratio * 100,
      displayPct: displayPcts[idx] ?? 0,
      length,
      dashLength,
      dashOffset,
      circumference,
    };
  });
}

/**
 * Normalizes age to a whole integer clamped to [min, max].
 */
export function normalizePredictionAge(
  age: number | null | undefined,
  fallback = 29,
  min = 18,
  max = 65,
): number {
  const base = typeof age === 'number' && Number.isFinite(age) ? age : fallback;
  return Math.max(min, Math.min(max, Math.round(base)));
}

/**
 * Normalizes years of experience to 0.5-year increments clamped to [0, age - 18].
 */
export function normalizePredictionExperience(
  years: number | null | undefined,
  age: number,
  fallback = 5,
): number {
  const maxExp = Math.max(0, Math.round(age) - 18);
  const base = typeof years === 'number' && Number.isFinite(years) ? years : fallback;
  const snapped = Math.round(base * 2) / 2;
  return Math.max(0, Math.min(maxExp, snapped));
}
