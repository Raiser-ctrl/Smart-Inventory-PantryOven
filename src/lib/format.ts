export const integerFormatter = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 0,
});

export const compactIntegerFormatter = new Intl.NumberFormat("id-ID", {
  notation: "compact",
  maximumFractionDigits: 0,
});

const exactFormatter = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 6,
});

export function formatInteger(value: number): string {
  return integerFormatter.format(value);
}

export function formatCompactInteger(value: number): string {
  return compactIntegerFormatter.format(value);
}

export function formatExactNumber(value: number): string {
  return exactFormatter.format(value);
}

/**
 * Returns a tooltip with the exact DB value only when rounding changes what is displayed.
 */
export function getExactTooltip(
  value: number,
  unit?: string
): string | undefined {
  if (!Number.isFinite(value) || Number.isInteger(value)) {
    return undefined;
  }

  const formatted = exactFormatter.format(value);
  return unit ? `Nilai asli: ${formatted} ${unit}` : `Nilai asli: ${formatted}`;
}
