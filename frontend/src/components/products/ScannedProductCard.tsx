'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Package } from 'lucide-react';
import type { ProductLookupResult, ProductSpecifications } from '@/types/product';
import { resolveImageUrl } from '@/lib/images/resolveImageUrl';
import { formatPrice } from '@/utils/formatPrice';

interface ScannedProductCardProps {
  /** The lookup to show. Cost fields appear only when the API sent them (admins). */
  result: ProductLookupResult;
}

const specChips = (specs: ProductSpecifications): string[] =>
  [
    specs.size,
    specs.volume ? `${specs.volume} ${specs.volumeUnit ?? ''}`.trim() : null,
    specs.viscosity,
    specs.weight ? `${specs.weight} ${specs.weightUnit || 'kg'}` : null,
  ].filter((chip): chip is string => Boolean(chip));

const stockLabel = (available: number, reorderPoint: number): string => {
  if (available <= 0) return 'Out of stock';
  if (available <= reorderPoint) return 'Low';
  return 'In stock';
};

/**
 * Showcase of the product a quick scan found: identity, price, specs and stock.
 *
 * Renders exactly what the lookup returned. The API decides what a role may
 * see, so a salesperson's result carries no cost fields and only their own
 * branch's stock, and this card has nothing to hide.
 */
export function ScannedProductCard({ result }: ScannedProductCardProps) {
  const { product, stock, matchedBy } = result;
  const chips = specChips(product.specifications ?? {});
  const isOwnBranch = stock.scope === 'branch';

  return (
    <div className="space-y-4">
      <div className="flex gap-4">
        <div className="relative w-24 h-24 shrink-0 rounded-lg bg-gray-100 dark:bg-gray-800 overflow-hidden">
          {product.image ? (
            <Image src={resolveImageUrl(product.image)} alt={product.name} fill sizes="96px" className="object-cover" />
          ) : (
            <Package className="w-8 h-8 text-gray-400 absolute inset-0 m-auto" />
          )}
        </div>
        <div className="min-w-0">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {product.category?.name ?? 'Uncategorized'}
            {product.brand ? ` · ${product.brand}` : ''}
          </p>
          <h3 className="text-lg font-bold text-black dark:text-gray-100 break-words">{product.name}</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {product.sku}
            {product.barcode ? ` · ${product.barcode}` : ''}
            {matchedBy === 'sku' ? ' · matched by SKU' : ''}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <div>
          <p className="text-xs text-gray-500 dark:text-gray-400">Selling price</p>
          <p className="text-2xl font-bold text-black dark:text-gray-100">{formatPrice(product.sellingPrice)}</p>
        </div>
        {product.costPrice !== undefined && (
          <div>
            <p className="text-xs text-gray-500 dark:text-gray-400">Cost · margin</p>
            <p className="text-base font-medium text-black dark:text-gray-100">
              {formatPrice(product.costPrice)} · {product.profitMargin ?? 0}%
            </p>
          </div>
        )}
      </div>

      {chips.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {chips.map((chip) => (
            <span key={chip} className="px-2 py-1 text-xs rounded-md bg-gray-100 dark:bg-gray-800 text-black dark:text-gray-100">
              {chip}
            </span>
          ))}
        </div>
      )}

      {product.fits.length > 0 && (
        <p className="text-sm text-gray-600 dark:text-gray-300">
          <span className="font-medium">Fits:</span> {product.fits.join(', ')}
        </p>
      )}

      <div className="border border-gray-200 dark:border-gray-700 rounded-lg">
        <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 dark:border-gray-700">
          <span className="text-sm font-medium text-black dark:text-gray-100">
            {isOwnBranch ? 'Stock at your branch' : 'Stock at all branches'}
          </span>
          <span className="text-sm text-black dark:text-gray-100">{stock.totalAvailable} available</span>
        </div>
        {stock.branches.length === 0 ? (
          <p className="px-3 py-2 text-sm text-gray-500 dark:text-gray-400">
            {isOwnBranch ? 'Not stocked at your branch.' : 'Not stocked at any branch.'}
          </p>
        ) : (
          <ul className="divide-y divide-gray-200 dark:divide-gray-700">
            {stock.branches.map((branch) => (
              <li key={branch.branchId} className="px-3 py-2 text-sm flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-black dark:text-gray-100">{branch.branchName}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {branch.quantity} on hand
                    {branch.reservedQuantity > 0 ? `, ${branch.reservedQuantity} reserved` : ''}
                    {branch.location ? ` · ${branch.location}` : ''}
                    {branch.costPrice !== undefined ? ` · cost ${formatPrice(branch.costPrice)}` : ''}
                    {` · sells ${formatPrice(branch.sellingPrice)}`}
                  </p>
                </div>
                <span className="text-right">
                  <span className="block font-semibold text-black dark:text-gray-100">{branch.availableQuantity}</span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400">
                    {stockLabel(branch.availableQuantity, branch.reorderPoint)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Link href={`/products/${product._id}`} className="inline-block text-sm font-semibold text-black dark:text-gray-100 underline">
        Open product
      </Link>
    </div>
  );
}
