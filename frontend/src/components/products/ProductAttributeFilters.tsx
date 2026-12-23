'use client';

import React, { useCallback, useMemo } from 'react';
import { X } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Combobox, type ComboboxOption } from '@/components/ui/Combobox';
import { useActiveCategories } from '@/hooks/useCategories';
import { useActiveMotorcycleModels, groupByMake } from '@/hooks/useMotorcycleModels';
import { motorcycleModelLabel } from '@/types/motorcycleModel';

/** The product filters shared by the product list and the stock list, as typed. */
export interface ProductAttributeValues {
  category: string;
  brand: string;
  /** Comma-joined motorcycle model ids, the wire format the API expects. */
  motorcycleModel: string;
  minPrice: string;
  maxPrice: string;
}

interface ProductAttributeFiltersProps {
  values: ProductAttributeValues;
  /** Called on every change; the parent debounces and commits. */
  onChange: (key: keyof ProductAttributeValues, value: string) => void;
}

/** Splits the comma-joined filter value into ids, tolerating an empty string. */
const splitIds = (value: string): string[] => (value ? value.split(',').filter(Boolean) : []);

/**
 * Category, brand, motorcycle and price controls, rendered as grid cells for
 * the parent's filter grid. Shared by ProductFilters and StockFilters so both
 * lists filter products the same way.
 */
export const ProductAttributeFilters: React.FC<ProductAttributeFiltersProps> = ({ values, onChange }) => {
  const { data: categories, isLoading: categoriesLoading } = useActiveCategories();
  const { data: motorcycleModels, isLoading: motorcycleModelsLoading } = useActiveMotorcycleModels();

  const categoryOptions = useMemo<ComboboxOption[]>(
    () => (categories ?? []).map((cat) => ({ value: cat._id, label: cat.name })),
    [categories]
  );

  const selectedMotorcycleIds = splitIds(values.motorcycleModel);

  // Already-picked motorcycles drop out of the list, so the same filter cannot
  // be added twice. Grouped by make and pre-sorted for the combobox headings.
  const motorcycleOptions: ComboboxOption[] = groupByMake(
    (motorcycleModels ?? []).filter((m) => !selectedMotorcycleIds.includes(m._id))
  ).flatMap(({ make, models }) =>
    models.map((motorcycleModel) => ({
      value: motorcycleModel._id,
      label: motorcycleModelLabel(motorcycleModel),
      group: make,
    }))
  );

  const handleMotorcycleAdd = useCallback(
    (id: string) => {
      const current = splitIds(values.motorcycleModel);
      if (!id || current.includes(id)) return;
      onChange('motorcycleModel', [...current, id].join(','));
    },
    [values.motorcycleModel, onChange]
  );

  const handleMotorcycleRemove = useCallback(
    (id: string) => {
      onChange('motorcycleModel', splitIds(values.motorcycleModel).filter((v) => v !== id).join(','));
    },
    [values.motorcycleModel, onChange]
  );

  return (
    <>
      <div>
        <Combobox
          options={categoryOptions}
          value={values.category}
          onChange={(next) => onChange('category', next)}
          isLoading={categoriesLoading}
          ariaLabel="Category"
          placeholder="All categories"
          emptyOptionLabel="All categories"
        />
      </div>

      <div>
        <Input aria-label="Brand" placeholder="Brand" value={values.brand} onChange={(e) => onChange('brand', e.target.value)} />
      </div>

      {/* Multi-select: products fitting ANY picked motorcycle are shown, since a
          customer with two bikes wants the parts for either. */}
      <div className="sm:col-span-2">
        {/* Always holds '': an "add" control. The real state is the chip list. */}
        <Combobox
          options={motorcycleOptions}
          value=""
          onChange={handleMotorcycleAdd}
          isLoading={motorcycleModelsLoading}
          placeholder="Search a motorcycle to filter by..."
        />

        {selectedMotorcycleIds.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-2">
            {selectedMotorcycleIds.map((id) => {
              const motorcycleModel = motorcycleModels?.find((m) => m._id === id);
              const text = motorcycleModel ? motorcycleModelLabel(motorcycleModel) : 'Unknown motorcycle';

              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 px-2 py-1 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded text-xs"
                >
                  {text}
                  <button
                    type="button"
                    onClick={() => handleMotorcycleRemove(id)}
                    className="-my-1 -mr-1 p-2 text-gray-500 hover:text-gray-700 dark:hover:text-gray-200"
                    aria-label={`Remove ${text} filter`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Input
          type="number"
          aria-label="Lowest price"
          placeholder="Min price"
          value={values.minPrice}
          onChange={(e) => onChange('minPrice', e.target.value)}
          min={0}
        />
        <span className="text-gray-400">-</span>
        <Input
          type="number"
          aria-label="Highest price"
          placeholder="Max price"
          value={values.maxPrice}
          onChange={(e) => onChange('maxPrice', e.target.value)}
          min={0}
        />
      </div>
    </>
  );
};
