import { PART_MEASUREMENT_LABELS, type PartMeasurements } from '@/types/part';

/** A typed amount, or undefined when the box is empty or holds no number. */
export const amountOf = (text: string): number | undefined => {
  const value = text.trim() === '' ? NaN : Number(text);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
};

/** "clutch, spring , " as ['clutch', 'spring']. */
export const listOf = (text: string): string[] => [...new Set(text.split(',').map((entry) => entry.trim()).filter(Boolean))];

/** Only the measurements that were filled in. */
export const measurementsOf = (typed: Record<string, string>): PartMeasurements | undefined => {
  const known = Object.keys(PART_MEASUREMENT_LABELS).flatMap((name) => {
    const value = amountOf(typed[name] ?? '');
    return value ? [[name, value]] : [];
  });
  return known.length ? Object.fromEntries(known) : undefined;
};
