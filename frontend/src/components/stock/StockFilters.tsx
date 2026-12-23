'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Search, Filter, X, Camera } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { BarcodeScanner } from '@/components/scanner/BarcodeScanner';
import {
  ProductAttributeFilters,
  type ProductAttributeValues,
} from '@/components/products/ProductAttributeFilters';
import type { Branch } from '@/types';

/** Same 800ms as ProductFilters: one search idiom across the two list pages. */
const SEARCH_DEBOUNCE_MS = 800;

/** The stock filters that are typed or picked and committed on a debounce. */
export interface StockTypedFilters extends ProductAttributeValues {
  search: string;
}

interface StockFiltersProps {
  /** Committed values, read back from the URL. */
  values: StockTypedFilters;
  /** Called on a debounce, not per keystroke, with every typed filter. */
  onValuesChange: (values: StockTypedFilters) => void;
  branchId: string;
  onBranchChange: (value: string) => void;
  branches: Branch[];
  branchesLoading?: boolean;
  showLowStock: boolean;
  onShowLowStockChange: (value: boolean) => void;
  showOutOfStock: boolean;
  onShowOutOfStockChange: (value: boolean) => void;
  onReset: () => void;
}

const sameValues = (a: StockTypedFilters, b: StockTypedFilters) =>
  (Object.keys(a) as Array<keyof StockTypedFilters>).every((key) => a[key] === b[key]);

/**
 * Filters for the stock table: the product list's search and product filters
 * (category, brand, motorcycle, price), a barcode scanner that searches for
 * the scanned code, the branch, and the low/out-of-stock quick filters.
 */
export const StockFilters: React.FC<StockFiltersProps> = ({
  values,
  onValuesChange,
  branchId,
  onBranchChange,
  branches,
  branchesLoading = false,
  showLowStock,
  onShowLowStockChange,
  showOutOfStock,
  onShowOutOfStockChange,
  onReset,
}) => {
  // Typed values render from here, never from the URL: the commit ends in a
  // router transition, and a directly controlled input would lose characters
  // typed before it lands. Mirrored locally, pushed to the URL on a debounce.
  const [local, setLocal] = useState<StockTypedFilters>(values);
  const [scannerOpen, setScannerOpen] = useState(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The pending commit must call the current callback: an 800ms-old one closes
  // over an 800ms-old filter snapshot, and would revert a branch or quick-filter
  // change made in between. Kept current from an effect (no ref writes in render).
  const onValuesChangeRef = useRef(onValuesChange);
  useEffect(() => {
    onValuesChangeRef.current = onValuesChange;
  }, [onValuesChange]);

  // Prop-to-state resync during render, skipped while a debounce is pending so
  // the not-yet-committed URL does not wipe what was typed since.
  const [prevValues, setPrevValues] = useState(values);
  if (!sameValues(values, prevValues)) {
    setPrevValues(values);
    if (debounceTimerRef.current === null) setLocal(values);
  }

  const commitNow = useCallback((next: StockTypedFilters) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    onValuesChangeRef.current(next);
  }, []);

  const handleChange = useCallback(
    (key: keyof StockTypedFilters, value: string) => {
      const next = { ...local, [key]: value };
      setLocal(next);
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => {
        // Nulled before the commit so the resync above runs again afterwards.
        debounceTimerRef.current = null;
        onValuesChangeRef.current(next);
      }, SEARCH_DEBOUNCE_MS);
    },
    [local]
  );

  // A scan is a finished value, not typing in progress: search for it at once.
  const handleScan = useCallback(
    (code: string) => {
      const next = { ...local, search: code };
      setLocal(next);
      setScannerOpen(false);
      commitNow(next);
    },
    [local, commitNow]
  );

  const handleReset = useCallback(() => {
    // A pending timer would otherwise put the cleared filters straight back.
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setLocal({ search: '', category: '', brand: '', motorcycleModel: '', minPrice: '', maxPrice: '' });
    onReset();
  }, [onReset]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, []);

  const hasActiveFilters =
    Object.values(local).some(Boolean) || branchId || showLowStock || showOutOfStock;

  return (
    <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        {/* Search, with the scanner beside it */}
        <div className="sm:col-span-2 flex gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="text"
              value={local.search}
              onChange={(e) => handleChange('search', e.target.value)}
              aria-label="Search stock"
              placeholder="Search by product name, SKU, or barcode..."
              className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder-gray-500 focus:ring-2 focus:ring-yellow-500 focus:border-transparent"
            />
          </div>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setScannerOpen((open) => !open)}
            className="shrink-0"
            aria-pressed={scannerOpen}
          >
            <Camera className="w-4 h-4 mr-1" />
            {scannerOpen ? 'Close' : 'Scan'}
          </Button>
        </div>

        {/* Branch */}
        <div>
          <div className="relative">
            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <select
              aria-label="Branch"
              value={branchId}
              onChange={(e) => onBranchChange(e.target.value)}
              disabled={branchesLoading}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-yellow-500 focus:border-transparent appearance-none cursor-pointer"
            >
              <option value="">All Branches</option>
              {branches.map((branch) => (
                <option key={branch._id} value={branch._id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Category, brand, motorcycles and price, shared with the product list. */}
        <ProductAttributeFilters values={local} onChange={handleChange} />
      </div>

      {scannerOpen && (
        <div className="mt-4">
          <BarcodeScanner
            onScan={handleScan}
            onClose={() => setScannerOpen(false)}
            hint="Point at a barcode. Its stock in every branch you can see is listed below."
          />
        </div>
      )}

      {/* Quick Filters */}
      <div className="flex flex-wrap items-center gap-3 mt-4">
        <span className="text-sm text-gray-500 dark:text-gray-400">Quick filters:</span>

        <label className="inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={showLowStock}
            onChange={(e) => onShowLowStockChange(e.target.checked)}
            className="sr-only peer"
          />
          <div
            className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
              showLowStock
                ? 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-400 ring-1 ring-orange-500'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}
          >
            Low Stock
          </div>
        </label>

        <label className="inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={showOutOfStock}
            onChange={(e) => onShowOutOfStockChange(e.target.checked)}
            className="sr-only peer"
          />
          <div
            className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
              showOutOfStock
                ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 ring-1 ring-red-500'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}
          >
            Out of Stock
          </div>
        </label>

        {hasActiveFilters && (
          <Button variant="ghost" size="sm" onClick={handleReset} className="text-gray-500 hover:text-gray-700">
            <X className="w-4 h-4 mr-1" />
            Clear filters
          </Button>
        )}
      </div>
    </div>
  );
};

export default StockFilters;
