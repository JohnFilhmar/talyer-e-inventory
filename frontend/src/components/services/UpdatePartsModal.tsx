'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { Minus, Package, Plus, Trash2 } from 'lucide-react';
import { ProductPicker, QuantityInput } from '@/components/sales';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useUpdateParts } from '@/hooks/useServices';
import { useStockByBranch } from '@/hooks/useStock';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { buildPickerItems, type PickerItem } from '@/lib/sales/pickerItems';
import {
  formatCurrency,
  isPopulatedPartProduct,
  isPopulatedServiceBranch,
  type PartUsed,
  type ServiceOrder,
} from '@/types/service';

interface UpdatePartsModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: ServiceOrder;
}

interface PartEntry {
  productId: string;
  sku: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

const toEntry = (part: PartUsed): PartEntry => ({
  productId: isPopulatedPartProduct(part.product) ? part.product._id : part.product,
  sku: part.sku,
  name: part.name,
  quantity: part.quantity,
  unitPrice: part.unitPrice,
});

/**
 * Add, remove and count the parts used on a service job.
 *
 * Offers what the job's branch has in stock at that branch's price, because the
 * server charges the branch price for every line when the parts are saved. The
 * catalog price shown here before could differ from what the job was billed.
 * Mount it when it opens, so it always starts from the job's saved parts.
 */
export const UpdatePartsModal: React.FC<UpdatePartsModalProps> = ({ isOpen, onClose, order }) => {
  const [parts, setParts] = useState<PartEntry[]>(() => order.partsUsed.map(toEntry));
  const updateParts = useUpdateParts();

  const branchId = isPopulatedServiceBranch(order.branch) ? order.branch._id : order.branch;
  const { data: branchStock, isLoading, error: stockError } = useStockByBranch(branchId);
  const items = useMemo(() => buildPickerItems(branchStock, undefined, false), [branchStock]);
  const itemOf = useCallback((productId: string) => items.find((item) => item.product._id === productId), [items]);

  const priceOf = (part: PartEntry) => itemOf(part.productId)?.sellingPrice ?? part.unitPrice;
  const partsTotal = parts.reduce((sum, part) => sum + part.quantity * priceOf(part), 0);

  const quantityOf = useCallback(
    (productId: string) => parts.find((part) => part.productId === productId)?.quantity ?? 0,
    [parts]
  );

  const setQuantity = (productId: string, quantity: number) =>
    setParts((current) =>
      quantity < 1
        ? current.filter((part) => part.productId !== productId)
        : current.map((part) => (part.productId === productId ? { ...part, quantity } : part))
    );

  const handleAdd = (item: PickerItem): string => {
    const { _id: productId, name, sku } = item.product;
    const quantity = quantityOf(productId);
    if (quantity >= item.available) return `All ${item.available} available ${name} are already on this job.`;
    if (quantity > 0) setQuantity(productId, quantity + 1);
    else setParts((current) => [...current, { productId, sku, name, quantity: 1, unitPrice: item.sellingPrice }]);
    return `${name}: ${quantity + 1} on this job.`;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await updateParts.mutateAsync({
        orderId: order._id,
        payload: { partsUsed: parts.map(({ productId, quantity }) => ({ product: productId, quantity })) },
      });
      onClose();
    } catch {
      // Shown from updateParts.error below.
    }
  };

  const error = updateParts.error ?? stockError;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Parts for ${order.jobNumber}`} showCloseButton size="xl">
      <form onSubmit={handleSubmit} className="p-4 space-y-4">
        {error && <Alert variant="error">{apiErrorMessage(error, 'The parts were not saved.')}</Alert>}

        <ProductPicker
          items={items}
          isLoading={isLoading}
          quantityInCart={quantityOf}
          onAdd={handleAdd}
          onScan={(item) =>
            quantityOf(item.product._id) > 0
              ? `${item.product.name} is already on this job. Change its quantity below.`
              : handleAdd(item)
          }
        />

        {parts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-300 py-8 text-center text-gray-500 dark:border-gray-600 dark:text-gray-400">
            <Package className="mx-auto mb-2 h-8 w-8" />
            <p>No parts added yet</p>
          </div>
        ) : (
          <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-gray-700 dark:border-gray-700">
            {parts.map((part) => (
              <li key={part.productId} className="space-y-2 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 wrap-anywhere">
                    <p className="font-medium text-gray-900 dark:text-gray-100">{part.name}</p>
                    <p className="text-sm text-gray-500">
                      {part.sku} · {formatCurrency(priceOf(part))} each
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuantity(part.productId, 0)}
                    aria-label={`Remove ${part.name}`}
                    className="shrink-0 rounded p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setQuantity(part.productId, part.quantity - 1)}
                      aria-label={`One less ${part.name}`}
                      className="rounded border border-gray-300 p-2 hover:bg-gray-100 dark:border-gray-600 dark:hover:bg-gray-800"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <QuantityInput
                      value={part.quantity}
                      max={Math.max(itemOf(part.productId)?.available ?? part.quantity, 1)}
                      onChange={(quantity) => setQuantity(part.productId, quantity)}
                      label={part.name}
                    />
                    <button
                      type="button"
                      onClick={() => setQuantity(part.productId, part.quantity + 1)}
                      disabled={part.quantity >= (itemOf(part.productId)?.available ?? 0)}
                      aria-label={`One more ${part.name}`}
                      className="rounded border border-gray-300 p-2 hover:bg-gray-100 disabled:opacity-40 dark:border-gray-600 dark:hover:bg-gray-800"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                  <span className="font-medium text-gray-900 dark:text-gray-100">
                    {formatCurrency(part.quantity * priceOf(part))}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}

        <dl className="grid grid-cols-[1fr_auto] gap-y-1 rounded-lg bg-gray-50 p-3 text-sm text-gray-600 dark:bg-gray-800 dark:text-gray-400">
          <dt>Parts</dt>
          <dd className="text-right">{formatCurrency(partsTotal)}</dd>
          <dt>Labor</dt>
          <dd className="text-right">{formatCurrency(order.laborCost)}</dd>
          {order.otherCharges > 0 && (
            <>
              <dt>Other charges</dt>
              <dd className="text-right">{formatCurrency(order.otherCharges)}</dd>
            </>
          )}
          <dt className="pt-1 text-base font-semibold text-gray-900 dark:text-gray-100">Total</dt>
          <dd className="pt-1 text-right text-base font-bold text-gray-900 dark:text-gray-100">
            {formatCurrency(partsTotal + order.laborCost + order.otherCharges)}
          </dd>
        </dl>

        <div className="flex justify-end gap-3 border-t border-gray-200 pt-4 dark:border-gray-700">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={updateParts.isPending}>
            Save Parts
          </Button>
        </div>
      </form>
    </Modal>
  );
};

export default UpdatePartsModal;
