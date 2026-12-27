'use client';

import React from 'react';
import { PartPhoto } from './PartPhoto';
import { Spinner } from '@/components/ui/Spinner';
import { formatCurrency } from '@/types/service';
import { priceRangeText, type PartKind } from '@/types/part';

/** Chosen when no photo is the same part. */
export const NONE = 'none';

interface KindPickerProps {
  label: string;
  kinds: PartKind[];
  isLoading: boolean;
  /** A kind's id, `NONE`, or null while nothing is chosen. */
  value: string | null;
  onChange: (value: string) => void;
}

const cardClass = (chosen: boolean) =>
  `flex min-h-11 w-full flex-col gap-1 rounded-lg border-2 p-2 text-left text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400 ${
    chosen ? 'border-black bg-yellow-100 text-black' : 'border-gray-200 hover:border-black dark:border-gray-700'
  }`;

/** Photos of earlier parts to compare with the one in hand. People decide; the order is only a guess. */
export const KindPicker: React.FC<KindPickerProps> = ({ label, kinds, isLoading, value, onChange }) => (
  <fieldset>
    <legend className="mb-2 text-sm font-medium text-gray-900 dark:text-gray-100">{label}</legend>
    {isLoading ? (
      <div className="flex justify-center py-6"><Spinner size="md" /></div>
    ) : (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {kinds.map((kind) => (
          <button key={kind._id} type="button" aria-pressed={value === kind._id} onClick={() => onChange(kind._id)} className={cardClass(value === kind._id)}>
            {kind.photos[0] && <PartPhoto url={kind.photos[0]} alt="" className="aspect-square w-full" />}
            <span className="font-medium wrap-anywhere">{kind.name}</span>
            <span className="text-gray-600 dark:text-gray-400">{priceRangeText(kind.priceRange, formatCurrency) ?? 'No price yet'}</span>
            {kind.product && <span className="font-medium wrap-anywhere">Now in the catalogue: {kind.product.name}</span>}
            {kind.isSafetyPart && <span className="font-medium text-red-700 dark:text-red-400">Cannot be sold</span>}
          </button>
        ))}
        <button type="button" aria-pressed={value === NONE} onClick={() => onChange(NONE)} className={`${cardClass(value === NONE)} items-center justify-center font-medium`}>
          {kinds.length > 0 ? 'None of these' : 'Nothing like it yet'}
        </button>
      </div>
    )}
  </fieldset>
);

export default KindPicker;
