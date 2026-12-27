'use client';

import React from 'react';
import Link from 'next/link';
import { useAuth } from '@/hooks/useAuth';
import { usePartPieces } from '@/hooks/useParts';

/** How many parts wait for a price, linking to them. Nothing when there are none. */
export const PendingPartsNotice: React.FC = () => {
  const { isAdmin } = useAuth();
  const { data } = usePartPieces({ status: 'waiting', limit: 1 });
  const total = data?.pagination?.total ?? 0;
  if (total === 0) return null;

  return (
    <Link
      href="/parts"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-yellow-400 bg-yellow-50 p-4 font-medium text-black hover:bg-yellow-100"
    >
      <span>{total} {total === 1 ? 'part' : 'parts'} waiting for {isAdmin() ? 'your price' : 'a price from an admin'}</span>
      <span className="underline">{isAdmin() ? 'Review' : 'View'}</span>
    </Link>
  );
};

export default PendingPartsNotice;
