'use client';

import React, { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { useUpdateOrderStatus } from '@/hooks/useSales';
import {
  type SalesOrder,
  type OrderStatus,
  ORDER_STATUS_OPTIONS,
  getValidNextStatuses,
  getOrderStatusColor,
} from '@/types/sales';

interface UpdateStatusModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: SalesOrder;
}

/**
 * UpdateStatusModal component
 *
 * Modal for updating the status of a sales order.
 * Shows only valid status transitions based on current status.
 */
export const UpdateStatusModal: React.FC<UpdateStatusModalProps> = ({
  isOpen,
  onClose,
  order,
}) => {
  const [selectedStatus, setSelectedStatus] = useState<OrderStatus | ''>('');

  const updateStatusMutation = useUpdateOrderStatus();

  // Get valid next statuses based on current status
  const validNextStatuses = getValidNextStatuses(order.status);
  const availableOptions = ORDER_STATUS_OPTIONS.filter(
    (opt) => validNextStatuses.includes(opt.value)
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStatus) return;

    try {
      await updateStatusMutation.mutateAsync({
        orderId: order._id,
        payload: {
          status: selectedStatus,
        },
      });

      // Reset and close
      setSelectedStatus('');
      onClose();
    } catch {
      // Shown from the mutation error in the form.
    }
  };

  const handleClose = () => {
    setSelectedStatus('');
    updateStatusMutation.reset();
    onClose();
  };

  if (!isOpen) return null;

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="Update Order Status" showCloseButton>
          <form onSubmit={handleSubmit} className="p-4 space-y-4">
            {updateStatusMutation.error && (
              <Alert variant="error">{apiErrorMessage(updateStatusMutation.error, 'The status was not changed.')}</Alert>
            )}

            {/* Current Status */}
            <div>
              <p className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Current Status
              </p>
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getOrderStatusColor(order.status)}`}
                >
                  {order.status.charAt(0).toUpperCase() + order.status.slice(1)}
                </span>
                <span className="text-sm text-gray-500">
                  Order #{order.orderNumber}
                </span>
              </div>
            </div>

            {/* New Status Selection */}
            <div>
              <p className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                New Status
              </p>
              {availableOptions.length > 0 ? (
                <div className="grid grid-cols-2 gap-2">
                  {availableOptions.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setSelectedStatus(option.value)}
                      className={`min-h-12 px-3 py-2 rounded-lg border text-base font-medium ${
                        selectedStatus === option.value
                          ? 'border-black bg-yellow-400 text-black'
                          : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  No status transitions available from current status.
                </p>
              )}
            </div>

            {/* Warning for cancelled status */}
            {selectedStatus === 'cancelled' && (
              <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3">
                <p className="text-sm text-red-700 dark:text-red-400">
                  <strong>Warning:</strong> Cancelling this order will release any reserved stock
                  back to inventory. This action cannot be undone.
                </p>
              </div>
            )}

            {/* Warning for completed status */}
            {selectedStatus === 'completed' && (
              <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-3">
                <p className="text-sm text-blue-700 dark:text-blue-400">
                  <strong>Note:</strong> Completing this order will deduct the items from inventory.
                  {order.payment.status === 'paid' && ' A transaction record will also be created.'}
                </p>
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
              <Button type="button" variant="secondary" onClick={handleClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!selectedStatus || updateStatusMutation.isPending}
                isLoading={updateStatusMutation.isPending}
              >
                Update Status
              </Button>
            </div>
          </form>
    </Modal>
  );
};

export default UpdateStatusModal;
