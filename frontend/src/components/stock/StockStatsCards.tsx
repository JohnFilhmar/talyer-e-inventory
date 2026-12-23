'use client';

import React from 'react';
import {
  Package,
  AlertTriangle,
  TrendingUp,
  ArrowUpDown,
} from 'lucide-react';
import { StatCard } from '@/components/ui/StatCard';

interface StockStats {
  totalItems: number;
  totalValue: number;
  lowStockCount: number;
  outOfStockCount: number;
}

interface StockStatsCardsProps {
  stats?: StockStats;
  isLoading?: boolean;
}

/**
 * Format price in Philippine Peso
 */
function formatPrice(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * StockStatsCards component
 * 
 * Displays key stock statistics in a card grid layout.
 */
export const StockStatsCards: React.FC<StockStatsCardsProps> = ({
  stats,
  isLoading = false,
}) => {
  const totalItems = stats?.totalItems ?? 0;
  const totalValue = stats?.totalValue ?? 0;
  const lowStockCount = stats?.lowStockCount ?? 0;
  const outOfStockCount = stats?.outOfStockCount ?? 0;

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      <StatCard
        title="Total Stock Items"
        value={totalItems.toLocaleString()}
        icon={<Package className="w-6 h-6" />}
        iconClassName="bg-yellow-50 dark:bg-yellow-900/20 text-yellow-600 dark:text-yellow-400"
        isLoading={isLoading}
      />
      <StatCard
        title="Total Stock Value"
        value={formatPrice(totalValue)}
        icon={<TrendingUp className="w-6 h-6" />}
        iconClassName="bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400"
        isLoading={isLoading}
      />
      <StatCard
        title="Low Stock Items"
        value={lowStockCount.toLocaleString()}
        icon={<AlertTriangle className="w-6 h-6" />}
        iconClassName="bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400"
        isLoading={isLoading}
      />
      <StatCard
        title="Out of Stock"
        value={outOfStockCount.toLocaleString()}
        icon={<ArrowUpDown className="w-6 h-6" />}
        iconClassName="bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400"
        isLoading={isLoading}
      />
    </div>
  );
};

export default StockStatsCards;
