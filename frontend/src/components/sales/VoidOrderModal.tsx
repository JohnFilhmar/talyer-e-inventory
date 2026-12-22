'use client';

import React, { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Alert';
import { useVoidOrder } from '@/hooks/useSales';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import type { SalesOrder } from '@/types/sales';
import { QuantityInput } from './QuantityInput';

const COMMON_REASONS = ['Customer changed their mind', 'Wrong item', 'Wrong quantity', 'Duplicate order'];

interface VoidOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: SalesOrder;
}

/**
 * Take products off an order that is not both completed and paid, or void all
 * of it, which cancels it. A reason is required and stays on the order with
 * what was removed and who removed it. The server gives the stock back.
 */
export function VoidOrderModal({ isOpen, onClose, order }: VoidOrderModalProps) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [reason, setReason] = useState('');
  const { mutate, isPending, error, reset } = useVoidOrder();

  const chosen = order.items.filter((item) => (quantities[item._id] ?? 0) > 0);
  const wholeOrder = order.items.every((item) => quantities[item._id] === item.quantity);
  const setQuantity = (itemId: string, quantity: number) =>
    setQuantities((prev) => ({ ...prev, [itemId]: quantity }));

  const close = () => {
    setQuantities({});
    setReason('');
    reset();
    onClose();
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    mutate(
      {
        orderId: order._id,
        payload: {
          reason: reason.trim(),
          ...(!wholeOrder && {
            items: chosen.map((item) => ({ itemId: item._id, quantity: quantities[item._id] })),
          }),
        },
      },
      { onSuccess: close }
    );
  };

  return (
    <Modal isOpen={isOpen} onClose={close} title={`Void on ${order.orderNumber}`} size="lg" showCloseButton>
      <form onSubmit={submit} className="space-y-4 p-4">
        {error && <Alert variant="error">{apiErrorMessage(error, 'The void could not be recorded.')}</Alert>}

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">What to void</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setQuantities(
                  wholeOrder ? {} : Object.fromEntries(order.items.map((item) => [item._id, item.quantity]))
                )
              }
            >
              {wholeOrder ? 'Clear' : 'Whole order'}
            </Button>
          </div>
          {order.items.map((item) => {
            const quantity = quantities[item._id] ?? 0;
            return (
              <div
                key={item._id}
                className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 dark:border-gray-700 p-3"
              >
                <label className="flex min-w-0 items-center gap-3">
                  <input
                    type="checkbox"
                    checked={quantity > 0}
                    onChange={(event) => setQuantity(item._id, event.target.checked ? item.quantity : 0)}
                    className="h-5 w-5 shrink-0"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">{item.name}</span>
                    <span className="block text-xs text-gray-500">{item.quantity} on this order</span>
                  </span>
                </label>
                {quantity > 0 && item.quantity > 1 && (
                  <QuantityInput
                    value={quantity}
                    max={item.quantity}
                    onChange={(next) => setQuantity(item._id, next)}
                    label={`${item.name} to void`}
                  />
                )}
              </div>
            );
          })}
        </div>

        <div>
          <label htmlFor="void-reason" className="block text-sm font-medium text-gray-900 dark:text-gray-100">
            Reason <span className="text-red-500">*</span>
          </label>
          <div className="my-2 flex flex-wrap gap-1">
            {COMMON_REASONS.map((text) => (
              <button
                key={text}
                type="button"
                onClick={() => setReason(text)}
                className="rounded-full bg-gray-100 dark:bg-gray-800 px-3 py-1 text-xs text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700"
              >
                {text}
              </button>
            ))}
          </div>
          <textarea
            id="void-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={300}
            rows={2}
            className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 px-3 py-2 text-base focus:border-yellow-400 focus:outline-none"
          />
        </div>

        {wholeOrder && (
          <Alert variant="warning">Voiding everything cancels this order. This cannot be undone.</Alert>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={close}>
            Keep as is
          </Button>
          <Button
            type="submit"
            variant="danger"
            isLoading={isPending}
            disabled={chosen.length === 0 || reason.trim().length < 3}
          >
            {wholeOrder ? 'Void whole order' : 'Void selected'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
