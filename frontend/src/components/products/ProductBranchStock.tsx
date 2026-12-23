'use client';

import React from 'react';
import { Package, AlertTriangle, CheckCircle, XCircle, Minus, Plus } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { EditablePrice } from '@/components/stock/EditablePrice';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { Alert } from '@/components/ui/Alert';
import { useStockByProduct } from '@/hooks/useStock';
import { isPopulatedStockBranch, type ProductBranchStockRow } from '@/types/stock';

interface ProductBranchStockProps {
  productId: string;
  /** Opens the adjust form for one branch, set to add (1) or remove (-1). */
  onAdjust: (row: ProductBranchStockRow, direction: 1 | -1) => void;
  /** Rendered at the right of the header, e.g. the Add Stock to Branch control. */
  headerAction?: React.ReactNode;
}

/** Status badge for one branch's stock. */
function getStockStatus(row: ProductBranchStockRow) {
  if (row.quantity <= 0) return { label: 'Out of Stock', variant: 'error' as const, icon: XCircle };
  if (row.availableQuantity <= row.reorderPoint) {
    return { label: 'Low Stock', variant: 'warning' as const, icon: AlertTriangle };
  }
  return { label: 'In Stock', variant: 'success' as const, icon: CheckCircle };
}

const branchName = (row: ProductBranchStockRow) =>
  isPopulatedStockBranch(row.branch) ? row.branch.name : 'Unknown Branch';

/** The remove and add buttons for one branch. Remove is off at zero. */
function AdjustButtons({
  row,
  onAdjust,
}: {
  row: ProductBranchStockRow;
  onAdjust: ProductBranchStockProps['onAdjust'];
}) {
  const name = branchName(row);
  return (
    <div className="inline-flex gap-2">
      <Button
        variant="secondary"
        size="sm"
        onClick={() => onAdjust(row, -1)}
        disabled={row.quantity <= 0}
        aria-label={`Remove stock at ${name}`}
        title="Remove stock"
      >
        <Minus className="w-4 h-4" />
      </Button>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => onAdjust(row, 1)}
        aria-label={`Add stock at ${name}`}
        title="Add stock"
      >
        <Plus className="w-4 h-4" />
      </Button>
    </div>
  );
}

/**
 * Admin panel listing every branch this product has been stocked in, including
 * branches that have run out (0), with remove and add controls per branch.
 */
export const ProductBranchStock: React.FC<ProductBranchStockProps> = ({ productId, onAdjust, headerAction }) => {
  const { data, isLoading, error } = useStockByProduct(productId);

  if (isLoading) {
    return (
      <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
        <div className="flex items-center justify-center py-8">
          <Spinner size="md" />
          <span className="ml-2 text-gray-500">Loading stock information...</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
        <Alert variant="error" title="Error loading stock">
          {error.message}
        </Alert>
      </div>
    );
  }

  const branches = data?.branches ?? [];

  return (
    <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700">
      <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-2">
          <Package className="w-5 h-5 text-gray-500" />
          <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Stock by Branch</h3>
          {branches.length > 0 && (
            <Badge variant="secondary" size="sm">
              {branches.length} branch{branches.length !== 1 ? 'es' : ''}
            </Badge>
          )}
        </div>
        {headerAction}
      </div>

      {branches.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <Package className="w-12 h-12 text-gray-300 dark:text-gray-600 mx-auto mb-4" />
          <h4 className="text-lg font-medium text-gray-900 dark:text-gray-100 mb-2">No Stock Records</h4>
          <p className="text-gray-500 dark:text-gray-400">
            This product is not stocked in any branch yet. Use Add Stock to Branch to start.
          </p>
        </div>
      ) : (
        <>
          {/* Table - Desktop */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="bg-gray-50 dark:bg-gray-800 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  <th className="px-6 py-3 text-left">Branch</th>
                  <th className="px-6 py-3 text-right">Quantity</th>
                  <th className="px-6 py-3 text-right">Reserved</th>
                  <th className="px-6 py-3 text-right">Available</th>
                  <th className="px-6 py-3 text-right">Price</th>
                  <th className="px-6 py-3 text-center">Status</th>
                  <th className="px-6 py-3 text-right">Adjust</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                {branches.map((row) => {
                  const status = getStockStatus(row);
                  const StatusIcon = status.icon;
                  return (
                    <tr key={row._id} className="hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap font-medium text-gray-900 dark:text-gray-100">
                        {branchName(row)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right text-gray-900 dark:text-gray-100">
                        {row.quantity}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right text-gray-500 dark:text-gray-400">
                        {row.reservedQuantity}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right font-medium text-gray-900 dark:text-gray-100">
                        {row.availableQuantity}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right text-gray-900 dark:text-gray-100">
                        <EditablePrice stockId={row._id} price={row.sellingPrice} label={`this product at ${branchName(row)}`} canEdit />
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-center">
                        <Badge variant={status.variant} size="sm">
                          <StatusIcon className="w-3 h-3 mr-1" />
                          {status.label}
                        </Badge>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        <AdjustButtons row={row} onAdjust={onAdjust} />
                      </td>
                    </tr>
                  );
                })}

                <tr className="bg-gray-50 dark:bg-gray-800 font-semibold text-gray-900 dark:text-gray-100">
                  <td className="px-6 py-4">TOTAL</td>
                  <td className="px-6 py-4 text-right">{data?.totalQuantity ?? 0}</td>
                  <td className="px-6 py-4" />
                  <td className="px-6 py-4 text-right">{data?.totalAvailable ?? 0}</td>
                  <td className="px-6 py-4" colSpan={3} />
                </tr>
              </tbody>
            </table>
          </div>

          {/* Cards - Mobile */}
          <div className="md:hidden divide-y divide-gray-200 dark:divide-gray-700">
            {branches.map((row) => {
              const status = getStockStatus(row);
              const StatusIcon = status.icon;
              return (
                <div key={row._id} className="p-4">
                  <div className="flex items-center justify-between mb-3">
                    <span className="font-medium text-gray-900 dark:text-gray-100">{branchName(row)}</span>
                    <Badge variant={status.variant} size="sm">
                      <StatusIcon className="w-3 h-3 mr-1" />
                      {status.label}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-sm text-gray-900 dark:text-gray-100">
                    <div>
                      <span className="text-gray-500 dark:text-gray-400">Quantity:</span> {row.quantity}
                    </div>
                    <div>
                      <span className="text-gray-500 dark:text-gray-400">Available:</span>{' '}
                      <span className="font-medium">{row.availableQuantity}</span>
                    </div>
                    <div>
                      <span className="text-gray-500 dark:text-gray-400">Reserved:</span> {row.reservedQuantity}
                    </div>
                    <div className="col-span-2">
                      <span className="text-gray-500 dark:text-gray-400">Price:</span> <EditablePrice stockId={row._id} price={row.sellingPrice} label={`this product at ${branchName(row)}`} canEdit />
                    </div>
                  </div>
                  <div className="mt-3 flex justify-end">
                    <AdjustButtons row={row} onAdjust={onAdjust} />
                  </div>
                </div>
              );
            })}

            <div className="p-4 bg-gray-50 dark:bg-gray-800 flex justify-between items-center text-sm">
              <span className="font-semibold text-gray-900 dark:text-gray-100">TOTAL</span>
              <span className="text-gray-500 dark:text-gray-400">
                Quantity <span className="font-semibold text-gray-900 dark:text-gray-100">{data?.totalQuantity ?? 0}</span>
                {' · '}Available{' '}
                <span className="font-semibold text-gray-900 dark:text-gray-100">{data?.totalAvailable ?? 0}</span>
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default ProductBranchStock;
