'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Search, Filter, X } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import type { ProductListParams } from '@/types/product';
import { ProductAttributeFilters } from './ProductAttributeFilters';

interface ProductFiltersProps {
  filters: ProductListParams;
  onFilterChange: (filters: ProductListParams) => void;
  onReset?: () => void;
  /** Offer sorting by cost. Admins only: the API ignores it for everyone else. */
  allowCostSort?: boolean;
}

// Local filter state type for UI
interface LocalFilters {
  search: string;
  category: string;
  brand: string;
  /** Comma-joined motorcycle model ids — the wire format the API expects. */
  motorcycleModel: string;
  active: string;
  minPrice: string;
  maxPrice: string;
  sortBy: string;
  sortOrder: string;
}

/**
 * ProductFilters component
 * 
 * Filter controls for the product list with 800ms debounce on all inputs
 */
export const ProductFilters: React.FC<ProductFiltersProps> = ({
  filters,
  onFilterChange,
  onReset,
  allowCostSort = false,
}) => {
  
  // Local state for all filter inputs (for immediate UI feedback)
  const [localFilters, setLocalFilters] = useState<LocalFilters>({
    search: filters.search ?? '',
    category: filters.category ?? '',
    brand: filters.brand ?? '',
    motorcycleModel: filters.motorcycleModel ?? '',
    active: filters.active ?? '',
    minPrice: filters.minPrice?.toString() ?? '',
    maxPrice: filters.maxPrice?.toString() ?? '',
    sortBy: filters.sortBy ?? 'relevance',
    sortOrder: filters.sortOrder ?? 'asc',
  });
  
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Sync local filters when external filters change (e.g., reset).
  // This is deliberate prop-to-state derivation, done during render rather
  // than in a useEffect: adjusting state in response to a prop change inside
  // an effect causes an extra render pass (React first renders with stale
  // local state, then re-renders after the effect fires). Doing it during
  // render instead — guarded by a reference comparison against the previous
  // `filters` value — lets React apply the state update before painting,
  // avoiding that extra render. See https://react.dev/learn/you-might-not-need-an-effect
  // ("Adjusting some state when a prop changes"). The `prevFilters !== filters`
  // check mirrors the effect's old `[filters]` dependency: it only re-syncs
  // when the prop is a new reference, not on every render.
  //
  // The resync is skipped while a debounce is pending. `filters` is now backed
  // by the URL, so it arrives one asynchronous router transition *after* the
  // debounce commits — and by then the user may have typed more. Adopting that
  // stale value would wipe those characters and hand them back ~800ms later,
  // when the pending commit finally lands. Reachable by typing, pausing about a
  // second, and typing again. `prevFilters` is updated either way, so a skipped
  // resync does not fire spuriously on some later, unrelated render.
  const [prevFilters, setPrevFilters] = useState(filters);
  if (filters !== prevFilters) {
    setPrevFilters(filters);
    if (debounceTimerRef.current === null) {
      setLocalFilters({
        search: filters.search ?? '',
        category: filters.category ?? '',
        brand: filters.brand ?? '',
        motorcycleModel: filters.motorcycleModel ?? '',
        active: filters.active ?? '',
        minPrice: filters.minPrice?.toString() ?? '',
        maxPrice: filters.maxPrice?.toString() ?? '',
        sortBy: filters.sortBy ?? 'relevance',
        sortOrder: filters.sortOrder ?? 'asc',
      });
    }
  }

  // Apply filters to parent (called after debounce)
  const applyFilters = useCallback((newLocalFilters: LocalFilters) => {
    const newFilters: ProductListParams = {
      limit: filters.limit,
    };
    
    if (newLocalFilters.search) newFilters.search = newLocalFilters.search;
    if (newLocalFilters.category) newFilters.category = newLocalFilters.category;
    if (newLocalFilters.brand) newFilters.brand = newLocalFilters.brand;
    if (newLocalFilters.motorcycleModel) {
      newFilters.motorcycleModel = newLocalFilters.motorcycleModel;
    }
    if (newLocalFilters.active) newFilters.active = newLocalFilters.active;
    if (newLocalFilters.minPrice) newFilters.minPrice = Number(newLocalFilters.minPrice);
    if (newLocalFilters.maxPrice) newFilters.maxPrice = Number(newLocalFilters.maxPrice);
    if (newLocalFilters.sortBy) newFilters.sortBy = newLocalFilters.sortBy as ProductListParams['sortBy'];
    if (newLocalFilters.sortOrder) newFilters.sortOrder = newLocalFilters.sortOrder as 'asc' | 'desc';
    
    onFilterChange(newFilters);
  }, [filters.limit, onFilterChange]);

  // Debounced filter change handler
  const handleLocalChange = useCallback((key: keyof LocalFilters, value: string) => {
    const newLocalFilters = { ...localFilters, [key]: value };
    setLocalFilters(newLocalFilters);
    
    // Clear existing timer
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    
    // Set new debounce timer (800ms). The ref is nulled *before* committing so
    // the prop-to-state resync above knows nothing is pending any more — leave
    // it holding a spent timer id and that resync never runs again.
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      applyFilters(newLocalFilters);
    }, 800);
  }, [localFilters, applyFilters]);

  const handleReset = useCallback(() => {
    // A pending timer would otherwise fire after the reset and put the filters
    // the user just cleared straight back into the URL.
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    onReset?.();
  }, [onReset]);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  // `active: 'true'` is the list's default, not something the user chose, so it
  // must not count as an applied filter — otherwise the badge reads 1 and a
  // "Clear all" button appears on an untouched page.
  const activeFilterCount = Object.keys(filters).filter(
    (key) =>
      !['page', 'limit', 'sortBy', 'sortOrder'].includes(key) &&
      filters[key as keyof ProductListParams] &&
      !(key === 'active' && filters.active === 'true')
  ).length;

  return (
    <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-4 mb-6">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Filter className="w-5 h-5 text-gray-500" />
          <h3 className="font-medium text-gray-900 dark:text-gray-100">Filters</h3>
          {activeFilterCount > 0 && (
            <span className="px-2 py-0.5 text-xs font-medium bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200 rounded-full">
              {activeFilterCount}
            </span>
          )}
        </div>
        
        {activeFilterCount > 0 && onReset && (
          <Button variant="ghost" size="sm" onClick={handleReset}>
            <X className="w-4 h-4 mr-1" />
            Clear all
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        {/* Search */}
        <div className="sm:col-span-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              aria-label="Search products"
              placeholder="Search products..."
              value={localFilters.search}
              onChange={(e) => handleLocalChange('search', e.target.value)}
              className="pl-9"
            />
          </div>
        </div>

        {/* Category, brand, motorcycles and price, shared with the stock list. */}
        <ProductAttributeFilters values={localFilters} onChange={handleLocalChange} />

        {/* Status */}
        <div>
          <select
            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400 focus:border-transparent"
            aria-label="Status"
            value={localFilters.active}
            onChange={(e) => handleLocalChange('active', e.target.value)}
          >
            {/* Deleting a product is a soft delete (isActive false,
                isDiscontinued true), so "all" genuinely means archived rows
                included — worth saying, since the list defaults to active. */}
            <option value="true">Active only</option>
            <option value="false">Archived only</option>
            <option value="">Active + archived</option>
          </select>
        </div>

        {/* Sort */}
        <div className="flex gap-2">
          <select
            className="min-w-0 flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400 focus:border-transparent"
            aria-label="Sort by"
            value={localFilters.sortBy}
            onChange={(e) => handleLocalChange('sortBy', e.target.value)}
          >
            <option value="relevance">Best match</option>
            <option value="createdAt">Date Added</option>
            <option value="updatedAt">Last Updated</option>
            <option value="name">Name</option>
            <option value="sellingPrice">Price</option>
            {allowCostSort && <option value="costPrice">Cost</option>}
          </select>
          <select
            className="w-24 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400 focus:border-transparent"
            aria-label="Sort order"
            value={localFilters.sortOrder}
            onChange={(e) => handleLocalChange('sortOrder', e.target.value)}
          >
            <option value="asc">Asc</option>
            <option value="desc">Desc</option>
          </select>
        </div>
      </div>
    </div>
  );
};
