'use client';

import React, { useState } from 'react';
import { PackageSearch } from 'lucide-react';
import { PartFormModal } from './PartFormModal';
import { PartPhoto } from './PartPhoto';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { usePartPieces } from '@/hooks/useParts';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { formatCurrency } from '@/types/service';
import type { PartPiece } from '@/types/part';

interface PartsForSaleProps {
  branchId: string;
  isOnSale: (productId: string) => boolean;
  onAdd: (piece: PartPiece) => void;
}

/**
 * The part of New Sale for things that are not in the catalogue: describe one,
 * see whether an admin has priced it yet, and add a priced one to the sale.
 */
export const PartsForSale: React.FC<PartsForSaleProps> = ({ branchId, isOnSale, onAdd }) => {
  const [formOpen, setFormOpen] = useState(false);
  const [search, setSearch] = useState('');
  // ponytail: the newest 100 of a branch, the server's page cap. Search on the server if a branch keeps more unsold.
  const forSale = usePartPieces({ branch: branchId, status: 'for_sale', limit: 100 });
  const waiting = usePartPieces({ branch: branchId, status: 'waiting', limit: 100 });

  const words = search.trim().toLowerCase();
  const ready = (forSale.data?.data ?? []).filter((piece) => piece.state === 'for_sale');
  const shown = ready.filter((piece) => `${piece.number} ${piece.number.replace(/\D+0*/, '')} ${piece.description} ${piece.tags.join(' ')}`.toLowerCase().includes(words));
  const pending = waiting.data?.data ?? [];

  return (
    <section className="my-4 space-y-3 border-y border-gray-200 py-4 dark:border-gray-700">
      <Button type="button" variant="outline" onClick={() => setFormOpen(true)}>
        <PackageSearch className="mr-2 h-5 w-5" />
        Part not in list
      </Button>
      {forSale.error && <Alert variant="error">{apiErrorMessage(forSale.error, 'Parts not in the list did not load.')}</Alert>}

      {pending.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-yellow-50 p-3 text-sm text-black">
          <span>Waiting for a price: {pending.map(({ number }) => number).join(', ')}</span>
          <Button type="button" size="sm" variant="secondary" isLoading={waiting.isFetching || forSale.isFetching}
            onClick={() => { waiting.refetch(); forSale.refetch(); }}>Check</Button>
        </div>
      )}

      {ready.length > 0 && (
        <div className="space-y-2">
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
            Parts not in the list, ready to sell ({ready.length})
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Number or description"
              onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
              className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-black focus:outline-none focus:ring-2 focus:ring-yellow-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100" />
          </label>
          <ul className="max-h-72 divide-y divide-gray-200 overflow-y-auto rounded-md border border-gray-200 dark:divide-gray-700 dark:border-gray-700">
            {shown.map((piece) => {
              const added = Boolean(piece.product && isOnSale(piece.product));
              return (
                <li key={piece._id} className="flex items-center gap-3 p-2 text-sm">
                  <PartPhoto url={piece.photo} alt="" className="h-14 w-14" />
                  <span className="min-w-0 flex-1 text-gray-900 wrap-anywhere dark:text-gray-100">
                    <strong>{piece.number}</strong> {piece.description}
                    <span className="block font-medium">{formatCurrency(piece.sellingPrice ?? 0)}</span>
                  </span>
                  <Button type="button" size="sm" disabled={added} onClick={() => onAdd(piece)}>{added ? 'Added' : 'Add'}</Button>
                </li>
              );
            })}
            {shown.length === 0 && <li className="p-3 text-sm text-gray-600 dark:text-gray-400">None match that.</li>}
          </ul>
        </div>
      )}
      {formOpen && <PartFormModal branchId={branchId} onClose={() => setFormOpen(false)} />}
    </section>
  );
};

export default PartsForSale;
