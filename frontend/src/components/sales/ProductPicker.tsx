'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Bike, Search, X } from 'lucide-react';
import { Combobox, type ComboboxOption } from '@/components/ui/Combobox';
import { MotorcycleModelBadges } from '@/components/motorcycle-models';
import { useClickOutside } from '@/hooks/useClickOutside';
import { useActiveMotorcycleModels, groupByMake } from '@/hooks/useMotorcycleModels';
import { searchPickerItems, resolveEnter, type PickerItem } from '@/lib/sales/pickerItems';
import { motorcycleModelLabel } from '@/types/motorcycleModel';

/** Rows shown at once; the footer says when there are more. */
const MAX_ROWS = 20;

const currency = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });

interface ProductPickerProps {
  /** What may be sold at the branch (buildPickerItems). */
  items: PickerItem[];
  /** The items are on their way. Typing and the motorcycle filter work meanwhile. */
  isLoading: boolean;
  /** Units of a product already on the sale; 0 when it is not. */
  quantityInCart: (productId: string) => number;
  /** Adds one unit to the sale and returns what happened, to show under the box. */
  onAdd: (item: PickerItem) => string;
  /** Same, for a scanned barcode or SKU, which never raises a quantity. */
  onScan: (item: PickerItem) => string;
}

/**
 * Product search for a sale. Lists products as soon as it is focused, narrows
 * while typing, and works from the keyboard: arrows move, Enter adds, Escape
 * closes. A USB barcode scanner types a code and presses Enter, so Enter on a
 * product's exact barcode or SKU adds that product, and Enter never submits
 * the sale form around it.
 */
export function ProductPicker({ items, isLoading, quantityInCart, onAdd, onScan }: ProductPickerProps) {
  const listId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const [search, setSearch] = useState('');
  const [motorcycle, setMotorcycle] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  const { data: motorcycleModels, isLoading: motorcycleModelsLoading } = useActiveMotorcycleModels();
  const motorcycleOptions = useMemo<ComboboxOption[]>(
    () =>
      groupByMake(motorcycleModels ?? []).flatMap(({ make, models }) =>
        models.map((model) => ({ value: model._id, label: motorcycleModelLabel(model), group: make }))
      ),
    [motorcycleModels]
  );

  const matches = useMemo(() => searchPickerItems(items, search, motorcycle), [items, search, motorcycle]);
  const rows = matches.slice(0, MAX_ROWS);
  const active = Math.min(activeIndex, Math.max(rows.length - 1, 0));

  const close = useCallback(() => setIsOpen(false), []);
  useClickOutside(containerRef, isOpen, close);

  useEffect(() => {
    if (!isOpen) return;
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, isOpen]);

  const add = (item: PickerItem, scanned = false) => {
    setMessage(scanned ? onScan(item) : onAdd(item));
    setSearch('');
    setActiveIndex(0);
    setIsOpen(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        event.preventDefault();
        if (!isOpen) setIsOpen(true);
        else if (rows.length > 0) {
          const step = event.key === 'ArrowDown' ? 1 : -1;
          setActiveIndex((active + step + rows.length) % rows.length);
        }
        break;
      case 'Enter': {
        // Always, open or not: this box is inside the sale form.
        event.preventDefault();
        const choice = resolveEnter(items, search, isOpen ? rows[active] : undefined);
        if (choice) add(choice.item, choice.scanned);
        else if (isLoading) setMessage('Products are still loading. Try again in a moment.');
        else if (search.trim()) setMessage(`Nothing to sell here matches "${search.trim()}".`);
        break;
      }
      case 'Escape':
        if (isOpen) close();
        else setSearch('');
        break;
      case 'Tab':
        close();
        break;
      default:
        break;
    }
  };

  return (
    <div className="mb-4 space-y-3">
      <div>
        <span className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          <Bike className="w-4 h-4 inline mr-1" />
          Fits motorcycle
        </span>
        <Combobox
          options={motorcycleOptions}
          value={motorcycle}
          onChange={(next) => {
            setMotorcycle(next);
            setActiveIndex(0);
            // Clearing the filter is not a request to browse.
            setIsOpen(next !== '');
          }}
          isLoading={motorcycleModelsLoading}
          placeholder="Any motorcycle"
          emptyOptionLabel="Any motorcycle"
        />
      </div>

      <div ref={containerRef} className="relative">
        <Search className="absolute left-3 top-2.5 w-5 h-5 text-gray-400" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="Search products to sell"
          aria-expanded={isOpen}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={isOpen && rows.length > 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          placeholder="Name, brand, SKU, barcode or motorcycle..."
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setActiveIndex(0);
            setMessage(null);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onClick={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          className="w-full pl-10 pr-10 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        />
        {search && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setMessage(null);
              inputRef.current?.focus();
            }}
            className="absolute right-1 top-1 p-2 text-gray-500 hover:text-gray-700 dark:hover:text-gray-200"
            aria-label="Clear product search"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {isOpen && (
          <div className="absolute z-20 w-full mt-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg">
            <ul ref={listRef} id={listId} role="listbox" aria-label="Products" className="max-h-80 overflow-y-auto">
              {rows.map((item, index) => {
                const { product } = item;
                const inCart = quantityInCart(product._id);
                return (
                  <li
                    key={item.key}
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={index === active}
                    onMouseMove={() => setActiveIndex(index)}
                    onClick={() => add(item)}
                    className={`flex items-center justify-between gap-3 px-4 py-3 cursor-pointer border-b border-gray-100 dark:border-gray-700 last:border-b-0 ${
                      index === active ? 'bg-blue-50 dark:bg-gray-700' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-gray-900 dark:text-gray-100">{product.name}</p>
                      <p className="text-sm text-gray-500">
                        {[product.brand, product.sku].filter(Boolean).join(' · ')} ·{' '}
                        {item.stocked ? `${item.available} available` : 'Not stocked here'}
                      </p>
                      <MotorcycleModelBadges
                        motorcycleModels={product.motorcycleModels}
                        max={3}
                        className="mt-1"
                      />
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-medium text-green-600 dark:text-green-400">
                        {item.sellingPrice > 0 ? (
                          currency.format(item.sellingPrice)
                        ) : (
                          <span className="text-amber-600 dark:text-amber-400">No price</span>
                        )}
                      </p>
                      {inCart > 0 && <p className="text-xs font-medium text-black dark:text-gray-100">{inCart} added</p>}
                    </div>
                  </li>
                );
              })}
            </ul>
            {rows.length === 0 && (
              <p className="p-4 text-center text-sm text-gray-500">
                {isLoading
                  ? 'Loading products...'
                  : motorcycle ? 'Nothing to sell here fits this motorcycle and search.' : 'No products found.'}
              </p>
            )}
            {matches.length > rows.length && (
              <p className="px-4 py-2 text-xs text-gray-500 border-t border-gray-100 dark:border-gray-700">
                Showing {rows.length} of {matches.length}. Keep typing to narrow it down.
              </p>
            )}
          </div>
        )}
      </div>

      <p className="text-sm text-gray-900 dark:text-gray-100" role="status" aria-live="polite">
        {message}
      </p>
    </div>
  );
}
