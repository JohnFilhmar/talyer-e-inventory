'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useSetAllowNegativeStock } from '@/hooks/useBranches';

interface NegativeStockToggleProps {
  branchId: string;
  enabled: boolean;
}

/**
 * Admin switch for selling without stock at one branch. While on, sales there
 * may include products the branch has no stock of, and stock goes below zero.
 * Turning it on asks for confirmation first; turning it off does not.
 */
export function NegativeStockToggle({ branchId, enabled }: NegativeStockToggleProps) {
  const [confirming, setConfirming] = useState(false);
  const { mutate, isPending, error } = useSetAllowNegativeStock();

  const apply = (next: boolean) => mutate({ id: branchId, enabled: next }, { onSuccess: () => setConfirming(false) });

  return (
    <div className="border-t border-gray-200 pt-3 space-y-2">
      <div className="flex justify-between items-center gap-4">
        <div>
          <p className="text-gray-900 font-medium">Sell without stock</p>
          <p className="text-sm text-gray-500">
            {enabled
              ? 'On: sales here can include products with no stock, and stock goes below zero.'
              : 'Off: sales here are limited to the stock on hand.'}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Sell without stock"
          disabled={isPending || confirming}
          onClick={() => (enabled ? apply(false) : setConfirming(true))}
          className={`relative inline-flex after:absolute after:-inset-2 after:content-[''] h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
            enabled ? 'bg-yellow-400' : 'bg-gray-300'
          }`}
        >
          <span
            className={`inline-block h-5 w-5 mt-0.5 rounded-full bg-white shadow transition-transform ${
              enabled ? 'translate-x-5' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>

      {confirming && (
        <div className="rounded-lg bg-yellow-50 border border-yellow-200 p-3 text-sm text-gray-800">
          <p>
            Turn on selling without stock for this branch? Every sale will go through even when the
            product has no stock here, and stock counts will go below zero until restocked.
          </p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="primary" onClick={() => apply(true)} disabled={isPending}>
              Turn on
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setConfirming(false)} disabled={isPending}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error.message}</p>}
    </div>
  );
}
