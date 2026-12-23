'use client';

import React from 'react';
import {
  Wrench,
  Clock,
  Calendar,
  PhilippinePeso,
} from 'lucide-react';
import { StatCard } from '@/components/ui/StatCard';
import type { ServiceStats } from '@/types/service';

interface ServiceStatsCardsProps {
  stats?: ServiceStats;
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
 * ServiceStatsCards component
 *
 * Displays key service statistics in a grid of cards.
 */
export const ServiceStatsCards: React.FC<ServiceStatsCardsProps> = ({
  stats,
  isLoading = false,
}) => {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      <StatCard
        title="Total Jobs"
        value={stats?.totalJobs ?? 0}
        icon={<Wrench className="w-5 h-5 sm:w-6 sm:h-6" />}
        iconClassName="bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400"
        isLoading={isLoading}
      />
      <StatCard
        title="In Progress"
        value={stats?.inProgressJobs ?? 0}
        icon={<Clock className="w-5 h-5 sm:w-6 sm:h-6" />}
        iconClassName="bg-yellow-100 dark:bg-yellow-900/30 text-yellow-600 dark:text-yellow-400"
        isLoading={isLoading}
      />
      <StatCard
        title="Scheduled"
        value={stats?.scheduledJobs ?? 0}
        icon={<Calendar className="w-5 h-5 sm:w-6 sm:h-6" />}
        iconClassName="bg-purple-100 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400"
        isLoading={isLoading}
      />
      <StatCard
        title="Today's Revenue"
        value={formatCurrency(stats?.todayRevenue ?? 0)}
        icon={<PhilippinePeso className="w-5 h-5 sm:w-6 sm:h-6" />}
        iconClassName="bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400"
        isLoading={isLoading}
      />
    </div>
  );
};

export default ServiceStatsCards;
