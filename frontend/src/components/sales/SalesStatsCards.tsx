'use client';

import React from 'react';
import {
  ShoppingCart,
  Clock,
  PhilippinePeso,
  TrendingUp,
} from 'lucide-react';
import { StatCard } from '@/components/ui/StatCard';
import type { SalesStats } from '@/types/sales';

interface SalesStatsCardsProps {
  stats?: SalesStats;
  isLoading?: boolean;
}

/**
 * Format currency in Philippine Peso
 */
function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * SalesStatsCards component
 *
 * Displays key sales statistics in a grid of cards.
 */
export const SalesStatsCards: React.FC<SalesStatsCardsProps> = ({
  stats,
  isLoading = false,
}) => {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      <StatCard
        title="Total Orders"
        value={stats?.orders.total ?? 0}
        icon={<ShoppingCart className="w-5 h-5 sm:w-6 sm:h-6" />}
        iconClassName="bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400"
        isLoading={isLoading}
      />
      <StatCard
        title="Pending Orders"
        value={stats?.orders.pending ?? 0}
        icon={<Clock className="w-5 h-5 sm:w-6 sm:h-6" />}
        iconClassName="bg-yellow-100 dark:bg-yellow-900/30 text-yellow-600 dark:text-yellow-400"
        isLoading={isLoading}
      />
      <StatCard
        title="Today's Revenue"
        value={formatCurrency(stats?.revenue.today ?? 0)}
        icon={<PhilippinePeso className="w-5 h-5 sm:w-6 sm:h-6" />}
        iconClassName="bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400"
        isLoading={isLoading}
      />
      <StatCard
        title="Month Revenue"
        value={formatCurrency(stats?.revenue.month ?? 0)}
        icon={<TrendingUp className="w-5 h-5 sm:w-6 sm:h-6" />}
        iconClassName="bg-purple-100 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400"
        isLoading={isLoading}
      />
    </div>
  );
};

export default SalesStatsCards;
