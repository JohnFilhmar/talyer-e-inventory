'use client';

import React, { useState, useMemo } from 'react';
import { PhilippinePeso } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Alert } from '@/components/ui/Alert';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { useUpdateServicePayment } from '@/hooks/useServices';
import {
  ServiceOrder,
  ServicePaymentStatus,
  PaymentMethod,
  PAYMENT_METHOD_OPTIONS,
  SERVICE_PAYMENT_STATUS_OPTIONS,
} from '@/types/service';

interface UpdateServicePaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: ServiceOrder;
}

/**
 * Format currency in Philippine Peso
 */
function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
  }).format(amount);
}

/**
 * Get CSS classes for payment status badge
 */
function getPaymentStatusColor(status: ServicePaymentStatus): string {
  const colors: Record<ServicePaymentStatus, string> = {
    pending: 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300',
    partial: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
    paid: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
  };
  return colors[status] || 'bg-gray-100 text-gray-800';
}

/**
 * UpdateServicePaymentModal component
 *
 * Modal for updating payment information on a service order.
 * Shows balance due, payment method, and amount paid.
 * Auto-determines payment status based on amount paid.
 */
export const UpdateServicePaymentModal: React.FC<UpdateServicePaymentModalProps> = ({
  isOpen,
  onClose,
  order,
}) => {
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | undefined>(
    order.payment.method
  );
  const [amountPaid, setAmountPaid] = useState<string>(
    order.payment.amountPaid.toString()
  );

  const updatePaymentMutation = useUpdateServicePayment();

  // Calculate balance
  const totalDue = order.totalAmount;
  const currentAmountPaid = parseFloat(amountPaid) || 0;
  const balance = totalDue - currentAmountPaid;
  const change = currentAmountPaid > totalDue ? currentAmountPaid - totalDue : 0;

  // Auto-determine payment status based on amount
  const derivedPaymentStatus = useMemo((): ServicePaymentStatus => {
    if (currentAmountPaid >= totalDue) {
      return 'paid';
    } else if (currentAmountPaid > 0) {
      return 'partial';
    }
    return 'pending';
  }, [currentAmountPaid, totalDue]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      await updatePaymentMutation.mutateAsync({
        orderId: order._id,
        payload: {
          paymentMethod: paymentMethod,
          amountPaid: currentAmountPaid,
        },
      });

      onClose();
    } catch {
      // Shown from the mutation error in the form.
    }
  };

  const handleClose = () => {
    // Reset to original values
    setPaymentMethod(order.payment.method);
    setAmountPaid(order.payment.amountPaid.toString());
    onClose();
  };

  // Quick amount buttons
  // Denominations *add* to what has been entered, so tendered cash can be
  // tallied the way it is handed over — two ₱100 notes is two taps rather than
  // mental arithmetic. 'Exact' and 'Clear' set an absolute value, since those
  // are corrections rather than counts.
  const quickAmounts: Array<{ label: string; amount: number; mode: 'add' | 'set' }> = [
    { label: 'Exact', amount: totalDue, mode: 'set' },
    { label: 'Clear', amount: 0, mode: 'set' },
    { label: '₱100', amount: 100, mode: 'add' },
    { label: '₱500', amount: 500, mode: 'add' },
    { label: '₱1000', amount: 1000, mode: 'add' },
  ];

  const applyQuickAmount = (qa: { amount: number; mode: 'add' | 'set' }) => {
    const current = Number(amountPaid) || 0;
    const next = qa.mode === 'add' ? current + qa.amount : qa.amount;
    setAmountPaid(next.toString());
  };

  if (!isOpen) return null;

  // Don't allow payment updates for cancelled orders
  const isPaymentLocked = order.status === 'cancelled';

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="Update Payment" showCloseButton>
          <form onSubmit={handleSubmit} className="p-4 space-y-4">
            {updatePaymentMutation.error && (
              <Alert variant="error">{apiErrorMessage(updatePaymentMutation.error, 'The payment was not saved.')}</Alert>
            )}

            {/* Order Summary */}
            <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="shrink-0 text-gray-600 dark:text-gray-400">Job Number</span>
                <span className="font-mono font-medium text-gray-900 dark:text-gray-100">
                  {order.jobNumber}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="shrink-0 text-gray-600 dark:text-gray-400">Total Due</span>
                <span className="font-medium text-gray-900 dark:text-gray-100">
                  {formatCurrency(totalDue)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="shrink-0 text-gray-600 dark:text-gray-400">Current Status</span>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${getPaymentStatusColor(order.payment.status)}`}
                >
                  {SERVICE_PAYMENT_STATUS_OPTIONS.find(opt => opt.value === order.payment.status)?.label || order.payment.status}
                </span>
              </div>
            </div>

            {isPaymentLocked ? (
              <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-3">
                <p className="text-sm text-yellow-700 dark:text-yellow-400">
                  Payment cannot be updated for cancelled orders.
                </p>
              </div>
            ) : (
              <>
                {/* Payment Method */}
                <div>
                  <p className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Payment Method
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {PAYMENT_METHOD_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setPaymentMethod(option.value as PaymentMethod)}
                        className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                          paymentMethod === option.value
                            ? 'border-black bg-yellow-400 text-black'
                            : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Amount Paid */}
                <div>
                  <label
                    htmlFor="amount-paid"
                    className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                  >
                    Amount Paid
                  </label>
                  <div className="relative">
                    <PhilippinePeso className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                    <input
                      id="amount-paid"
                      type="number"
                      step="0.01"
                      min="0"
                      value={amountPaid}
                      onChange={(e) => setAmountPaid(e.target.value)}
                      className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-yellow-400 focus:border-transparent"
                      placeholder="0.00"
                    />
                  </div>

                  {/* Quick Amount Buttons */}
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    {quickAmounts.map((qa) => (
                      <button
                        key={qa.label}
                        type="button"
                        onClick={() => applyQuickAmount(qa)}
                        className="min-h-9 px-3 py-1.5 text-sm font-medium text-black dark:text-gray-100 bg-gray-100 dark:bg-gray-800 rounded hover:bg-gray-200 dark:hover:bg-gray-700"
                      >
                        {qa.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Balance / Change Display */}
                <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3 space-y-2">
                  {change > 0 ? (
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-gray-600 dark:text-gray-400">Change</span>
                      <span className="text-lg font-bold text-green-600 dark:text-green-400">
                        {formatCurrency(change)}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-gray-600 dark:text-gray-400">Balance Due</span>
                      <span
                        className={`text-lg font-bold ${
                          balance > 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-green-600 dark:text-green-400'
                        }`}
                      >
                        {formatCurrency(Math.max(0, balance))}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="shrink-0 text-gray-600 dark:text-gray-400">New Status</span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${getPaymentStatusColor(derivedPaymentStatus)}`}
                    >
                      {SERVICE_PAYMENT_STATUS_OPTIONS.find(opt => opt.value === derivedPaymentStatus)?.label || derivedPaymentStatus}
                    </span>
                  </div>
                </div>

                {/* Info note for completed orders */}
                {order.status === 'completed' && derivedPaymentStatus === 'paid' && order.payment.status !== 'paid' && (
                  <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-3">
                    <p className="text-sm text-blue-700 dark:text-blue-400">
                      <strong>Note:</strong> Since this service is completed, marking it as paid will finalize the transaction.
                    </p>
                  </div>
                )}
              </>
            )}

            {/* Actions */}
            <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
              <Button type="button" variant="secondary" onClick={handleClose}>
                Cancel
              </Button>
              {!isPaymentLocked && (
                <Button
                  type="submit"
                  disabled={updatePaymentMutation.isPending}
                  isLoading={updatePaymentMutation.isPending}
                >
                  Update Payment
                </Button>
              )}
            </div>
          </form>
    </Modal>
  );
};

export default UpdateServicePaymentModal;
