'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X, Calendar } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  ORDER_STATUS_OPTIONS,
  PAYMENT_STATUS_OPTIONS,
  type OrderStatus,
  type PaymentStatus,
} from '@/types/sales';
import type { Branch } from '@/types/branch';
import { datePresets } from '@/lib/sales/orderSearch';

/** How long typing must pause before the list is searched. */
const SEARCH_DEBOUNCE_MS = 400;

const chipClass = (active: boolean) =>
  `px-3 py-1.5 text-sm rounded-full transition-colors ${
    active
      ? 'bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900'
      : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
  }`;

interface SalesFiltersProps {
  /** Committed search text, read back from the URL. */
  search: string;
  /** Called when typing pauses, on Enter and on clear; not per keystroke. */
  onSearchChange: (value: string) => void;
  branchId: string;
  onBranchChange: (value: string) => void;
  branches: Branch[];
  branchesLoading?: boolean;
  status: OrderStatus | '';
  onStatusChange: (value: OrderStatus | '') => void;
  paymentStatus: PaymentStatus | '';
  onPaymentStatusChange: (value: PaymentStatus | '') => void;
  startDate: string;
  endDate: string;
  onDateRangeChange: (startDate: string, endDate: string) => void;
  onReset: () => void;
  showBranchFilter?: boolean;
}

/**
 * Filter bar for sales orders: search by order, customer, phone or product,
 * branch, status, payment status, and a date range with one-tap presets.
 */
export const SalesFilters: React.FC<SalesFiltersProps> = ({
  search,
  onSearchChange,
  branchId,
  onBranchChange,
  branches,
  branchesLoading = false,
  status,
  onStatusChange,
  paymentStatus,
  onPaymentStatusChange,
  startDate,
  endDate,
  onDateRangeChange,
  onReset,
  showBranchFilter = true,
}) => {
  // What is being typed, until the committed `search` catches up with it. The
  // commit goes through the URL and lands a moment later, so rendering `search`
  // directly would drop characters.
  const [draft, setDraft] = useState<string | null>(null);
  const [prevSearch, setPrevSearch] = useState(search);
  if (search !== prevSearch) {
    setPrevSearch(search);
    if (draft === search) setDraft(null);
  }
  const text = draft ?? search;

  // The delayed commit must use the current callback: an older one would write
  // back the other filters as they were when the key was pressed.
  const onSearchChangeRef = useRef(onSearchChange);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    onSearchChangeRef.current = onSearchChange;
  }, [onSearchChange]);
  useEffect(() => () => clearTimeout(timerRef.current ?? undefined), []);

  const commitSearch = (value: string) => {
    clearTimeout(timerRef.current ?? undefined);
    if (value === search) setDraft(null);
    else onSearchChangeRef.current(value);
  };

  const handleType = (value: string) => {
    setDraft(value);
    clearTimeout(timerRef.current ?? undefined);
    timerRef.current = setTimeout(() => {
      if (value === search) setDraft(null);
      else onSearchChangeRef.current(value);
    }, SEARCH_DEBOUNCE_MS);
  };

  const handleReset = () => {
    clearTimeout(timerRef.current ?? undefined);
    setDraft(null);
    onReset();
  };

  const presets = useMemo(() => datePresets(new Date()), []);

  const hasFilters =
    text ||
    branchId ||
    status ||
    paymentStatus ||
    startDate ||
    endDate;

  return (
    <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-4 space-y-4">
      {/* Search and Branch */}
      <div className="flex flex-col sm:flex-row gap-4">
        {/* Search */}
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
          <input
            type="text"
            value={text}
            onChange={(e) => handleType(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitSearch(text);
              if (e.key === 'Escape' && text) {
                setDraft('');
                commitSearch('');
              }
            }}
            maxLength={100}
            aria-label="Search sales orders"
            placeholder="Order no., customer, phone, product, SKU or barcode..."
            className="w-full pl-10 pr-10 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder-gray-500 focus:ring-2 focus:ring-yellow-500 focus:border-transparent"
          />
          {text && (
            <button
              type="button"
              onClick={() => {
                setDraft('');
                commitSearch('');
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-gray-500 hover:text-gray-700 dark:hover:text-gray-200"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Branch Selector */}
        {showBranchFilter && (
          <select
            aria-label="Branch"
            value={branchId}
            onChange={(e) => onBranchChange(e.target.value)}
            disabled={branchesLoading}
            className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-yellow-500 focus:border-transparent w-full sm:w-auto sm:min-w-45"
          >
            <option value="">All Branches</option>
            {branches.map((branch) => (
              <option key={branch._id} value={branch._id}>
                {branch.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Status Filters */}
      <div className="flex flex-wrap gap-4">
        {/* Order Status */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
          <span className="text-sm text-gray-500 dark:text-gray-400">Status:</span>
          <div className="flex flex-wrap gap-1">
            <button
              onClick={() => onStatusChange('')}
              className={chipClass(status === '')}
            >
              All
            </button>
            {ORDER_STATUS_OPTIONS.map((option) => (
              <button
                key={option.value}
                onClick={() => onStatusChange(option.value as OrderStatus)}
                className={chipClass(status === option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {/* Payment Status */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
          <span className="text-sm text-gray-500 dark:text-gray-400">Payment:</span>
          <div className="flex flex-wrap gap-1">
            <button
              onClick={() => onPaymentStatusChange('')}
              className={chipClass(paymentStatus === '')}
            >
              All
            </button>
            {PAYMENT_STATUS_OPTIONS.map((option) => (
              <button
                key={option.value}
                onClick={() => onPaymentStatusChange(option.value as PaymentStatus)}
                className={chipClass(paymentStatus === option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Date Range */}
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex flex-wrap items-center gap-1">
          <Calendar className="w-4 h-4 text-gray-400 mr-1" />
          {presets.map((preset) => {
            const active = startDate === preset.startDate && endDate === preset.endDate;
            return (
              <button
                key={preset.label}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  active ? onDateRangeChange('', '') : onDateRangeChange(preset.startDate, preset.endDate)
                }
                className={chipClass(active)}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        <label className="flex w-full items-center gap-2 text-sm text-gray-500 dark:text-gray-400 sm:w-auto">
          From:
          <input
            type="date"
            value={startDate}
            max={endDate || undefined}
            onChange={(e) => onDateRangeChange(e.target.value, endDate)}
            className="min-w-0 flex-1 sm:flex-none px-3 py-1.5 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm focus:ring-2 focus:ring-yellow-500 focus:border-transparent"
          />
        </label>
        <label className="flex w-full items-center gap-2 text-sm text-gray-500 dark:text-gray-400 sm:w-auto">
          To:
          <input
            type="date"
            value={endDate}
            min={startDate || undefined}
            onChange={(e) => onDateRangeChange(startDate, e.target.value)}
            className="min-w-0 flex-1 sm:flex-none px-3 py-1.5 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm focus:ring-2 focus:ring-yellow-500 focus:border-transparent"
          />
        </label>

        {/* Reset Button */}
        {hasFilters && (
          <Button variant="secondary" size="sm" onClick={handleReset}>
            <X className="w-4 h-4 mr-1" />
            Clear Filters
          </Button>
        )}
      </div>
    </div>
  );
};

export default SalesFilters;
