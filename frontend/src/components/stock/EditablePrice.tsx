'use client';

import React, { useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import { useUpdateStockPrice } from '@/hooks/useStock';
import { apiErrorMessage } from '@/lib/apiErrorMessage';

const currency = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });

interface EditablePriceProps {
  /** The branch's stock record. */
  stockId: string;
  price: number;
  /** Names the product and branch, for screen readers. */
  label: string;
  /** Admins only: the API refuses a price change from anyone else. */
  canEdit?: boolean;
}

/**
 * What one branch charges for a product, edited in place: press the price, type,
 * Enter. Escape or the cross leaves it as it was. A branch that has no price
 * yet says so, since it would sell the product for nothing.
 */
export function EditablePrice({ stockId, price, label, canEdit = false }: EditablePriceProps) {
  // The text being typed; null while the price is only shown.
  const [draft, setDraft] = useState<string | null>(null);
  const { mutate, isPending, error, reset } = useUpdateStockPrice();

  const text = price > 0 ? currency.format(price) : 'No price';
  const tone = price > 0 ? '' : 'text-amber-600 dark:text-amber-400 font-medium';
  if (!canEdit) return <span className={tone}>{text}</span>;

  const close = () => {
    setDraft(null);
    reset();
  };

  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => setDraft(price > 0 ? String(price) : '')}
        aria-label={`Edit price of ${label}`}
        className={`inline-flex min-h-9 items-center gap-1 rounded px-1 -mx-1 hover:bg-gray-100 dark:hover:bg-gray-700 ${tone}`}
      >
        {text}
        <Pencil className="w-3 h-3 text-gray-400" />
      </button>
    );
  }

  const next = Number(draft);
  const valid = draft.trim() !== '' && Number.isFinite(next) && next >= 0;
  const save = () => {
    if (!valid || isPending) return;
    if (next === price) close();
    else mutate({ stockId, data: { sellingPrice: next } }, { onSuccess: close });
  };

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <span className="inline-flex items-center gap-1">
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          autoFocus
          onFocus={(event) => event.target.select()}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              save();
            }
            if (event.key === 'Escape') close();
          }}
          disabled={isPending}
          aria-label={`New price of ${label}`}
          className="w-24 px-2 py-1 text-right border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-yellow-400"
        />
        <button type="button" onClick={save} disabled={!valid || isPending} aria-label="Save price" className="p-2 text-green-600 disabled:opacity-40">
          <Check className="w-4 h-4" />
        </button>
        <button type="button" onClick={close} disabled={isPending} aria-label="Keep the old price" className="p-2 text-gray-500 hover:text-gray-700 dark:hover:text-gray-200">
          <X className="w-4 h-4" />
        </button>
      </span>
      {error && <span role="alert" className="text-xs text-red-600">{apiErrorMessage(error)}</span>}
    </span>
  );
}
