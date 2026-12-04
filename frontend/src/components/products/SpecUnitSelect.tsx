'use client';

import React from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';

interface SpecUnitSelectProps {
  /** Accessible name, e.g. "Weight unit". */
  label: string;
  /** Units offered, in display order. */
  units: readonly string[];
  /**
   * Text for the empty choice. For weight and dimensions this is the unit an
   * unset value has always meant ("kg", "cm"); for volume it is a prompt.
   */
  emptyLabel: string;
  /** `register('specifications.<field>Unit')` from react-hook-form. */
  registration: UseFormRegisterReturn;
  /** Validation message shown under the select. */
  error?: string;
}

/**
 * Compact unit picker that sits beside a specification number input.
 *
 * The empty option submits '' (stored as no unit), so a product saved before
 * units existed and one saved with the default read the same.
 */
export function SpecUnitSelect({ label, units, emptyLabel, registration, error }: SpecUnitSelectProps) {
  return (
    <div className="w-24 shrink-0">
      <select
        aria-label={label}
        aria-invalid={error ? true : undefined}
        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400 focus:border-transparent"
        {...registration}
      >
        <option value="">{emptyLabel}</option>
        {units.map((unit) => (
          <option key={unit} value={unit}>
            {unit}
          </option>
        ))}
      </select>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
