import React from 'react';
import { Spinner } from '@/components/ui/Spinner';

/** Lets a long amount break after a comma, never in the middle of a group. */
const breakAtCommas = (value: string | number) =>
  String(value)
    .split(/(?<=,)/)
    .map((group, index) => <React.Fragment key={index}>{index > 0 && <wbr />}{group}</React.Fragment>);

interface StatCardProps {
  title: string;
  value: string | number;
  icon: React.ReactNode;
  /** Tint classes for the icon tile, e.g. `bg-green-100 text-green-600`. */
  iconClassName: string;
  isLoading?: boolean;
}

/**
 * One headline figure on a summary row.
 *
 * The icon sits above the text until there is room beside it. Side by side in a
 * two-column phone grid it left the figure about 26px, so revenue read "₱4,0...".
 * The value wraps instead of truncating: a cut-off amount is a wrong amount.
 */
export const StatCard: React.FC<StatCardProps> = ({ title, value, icon, iconClassName, isLoading = false }) => (
  <div className="min-w-0 bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-3 sm:p-4">
    <div className="flex flex-col gap-2 xl:flex-row xl:items-center xl:gap-4">
      <div className={`w-fit shrink-0 rounded-lg p-2 xl:p-3 ${iconClassName}`}>{icon}</div>
      <div className="min-w-0">
        <p className="text-sm text-gray-600 dark:text-gray-400">{title}</p>
        {isLoading ? (
          <Spinner size="sm" />
        ) : (
          <p className="text-base sm:text-xl font-bold text-gray-900 dark:text-gray-100">{breakAtCommas(value)}</p>
        )}
      </div>
    </div>
  </div>
);

export default StatCard;
