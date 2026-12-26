'use client';

import React from 'react';
import Link from 'next/link';
import { useAuth } from '@/hooks/useAuth';
import { useSalesOrders } from '@/hooks/useSales';

/** How many refunds wait for an admin, linking to them. Nothing when there are none. */
export const PendingRefundsNotice: React.FC = () => {
  const { isAdmin } = useAuth();
  const { data } = useSalesOrders({ refundRequest: 'pending', limit: 1 });
  const total = data?.pagination?.total ?? 0;
  if (total === 0) return null;

  return (
    <Link
      href="/sales?refundRequest=pending"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-yellow-400 bg-yellow-50 p-4 font-medium text-black hover:bg-yellow-100"
    >
      <span>
        {total} {total === 1 ? 'refund' : 'refunds'} waiting for {isAdmin() ? 'your approval' : 'an admin'}
      </span>
      <span className="underline">{isAdmin() ? 'Review' : 'View'}</span>
    </Link>
  );
};

export default PendingRefundsNotice;
