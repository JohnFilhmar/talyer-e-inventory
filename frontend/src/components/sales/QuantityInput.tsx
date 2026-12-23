'use client';

import React, { useState } from 'react';
import { parseQuantity } from '@/lib/sales/quantity';

interface QuantityInputProps {
  value: number;
  /** Most that can be sold; the branch's available stock, or no real limit. */
  max: number;
  onChange: (quantity: number) => void;
  /** Names the product, for screen readers. */
  label: string;
}

/**
 * Quantity box for a line on the sale. The number applies on Enter or on
 * leaving the box, not per keystroke, so it can be cleared and retyped, and a
 * barcode scanned while it is focused is refused rather than sold as a count.
 */
export function QuantityInput({ value, max, onChange, label }: QuantityInputProps) {
  // What is being typed; null while the box just shows the current quantity.
  const [draft, setDraft] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const result = parseQuantity(draft, max);
    setDraft(null);
    setMessage(result.message ?? null);
    if (result.quantity !== undefined && result.quantity !== value) onChange(result.quantity);
  };

  return (
    <div className="relative">
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label={`Quantity of ${label}`}
        value={draft ?? value}
        onFocus={(event) => event.target.select()}
        onChange={(event) => {
          setDraft(event.target.value);
          setMessage(null);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            // This box is inside the sale form; Enter must not submit the sale.
            event.preventDefault();
            commit();
            event.currentTarget.select();
          }
          if (event.key === 'Escape') setDraft(null);
        }}
        className="w-16 px-2 py-1.5 text-center font-medium border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      {message && (
        <p role="alert" className="absolute left-1/2 top-full z-10 mt-1 -translate-x-1/2 whitespace-nowrap text-xs text-red-600 dark:text-red-400">
          {message}
        </p>
      )}
    </div>
  );
}
