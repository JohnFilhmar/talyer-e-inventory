'use client';

import React, { useState, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Plus,
  ShoppingCart,
  FileText,
  CreditCard,
  RefreshCw,
  User,
  Phone,
  Mail,
  MapPin,
  Calendar,
  Hash,
  Building,
  RotateCcw,
  Ban,
} from 'lucide-react';
import { useSalesOrder } from '@/hooks/useSales';
import { useSalesListStore } from '@/stores/salesListStore';
import { orderNeighbours } from '@/lib/sales/orderNeighbours';
import { Button } from '@/components/ui/Button';
import { RecordHistory } from '@/components/activity';
import { useAuth } from '@/hooks/useAuth';
import { Badge } from '@/components/ui/Badge';
import { Alert } from '@/components/ui/Alert';
import { Spinner } from '@/components/ui/Spinner';
import { UpdateStatusModal, UpdatePaymentModal, RefundOrderModal, RefundRequests, VoidOrderModal } from '@/components/sales';
import {
  type OrderStatus,
  type PaymentStatus,
  canChangeOrderStatus,
  formatPhoneDisplay,
  canVoidOrder,
  hasPendingRefund,
  isPopulatedOrderBranch,
  isPopulatedOrderUser,
  isPopulatedOrderProduct,
  PAYMENT_STATUS_OPTIONS,
} from '@/types/sales';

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
 * Format date for display
 */
function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString('en-PH', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Get order status badge variant
 */
function getOrderStatusVariant(status: OrderStatus): 'secondary' | 'warning' | 'success' | 'error' {
  switch (status) {
    case 'pending':
      return 'secondary';
    case 'processing':
      return 'warning';
    case 'completed':
      return 'success';
    case 'cancelled':
      return 'error';
    default:
      return 'secondary';
  }
}

/**
 * Get payment status badge variant
 */
function getPaymentStatusVariant(status: PaymentStatus): 'secondary' | 'warning' | 'success' | 'error' {
  switch (status) {
    case 'pending':
      return 'secondary';
    case 'partial':
      return 'warning';
    case 'paid':
      return 'success';
    case 'refunded':
      return 'error';
    default:
      return 'secondary';
  }
}

/**
 * Get payment method label
 */
function getPaymentMethodLabel(method: string): string {
  const labels: Record<string, string> = {
    cash: 'Cash',
    card: 'Card',
    gcash: 'GCash',
    paymaya: 'PayMaya',
    'bank-transfer': 'Bank Transfer',
  };
  return labels[method] || method;
}

/**
 * Order Detail Page
 *
 * Shows full details of a sales order with ability to update
 * status and payment information.
 */
export default function OrderDetailPage() {
  const params = useParams();
  const router = useRouter();
  const orderId = params.id as string;
  const { isAdmin } = useAuth();

  // Modal states
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [showVoidModal, setShowVoidModal] = useState(false);

  // Fetch order data
  const { data: order, isLoading, error, refetch } = useSalesOrder(orderId);

  // Back to the list as it was left, and through the orders it showed.
  const listUrl = useSalesListStore((state) => state.listUrl);
  const orderIds = useSalesListStore((state) => state.orderIds);
  const { previous, next } = orderNeighbours(orderIds, orderId);

  const canUpdateStatus = order ? canChangeOrderStatus(order) : false;

  // Refundable: completed, paid, and not already fully refunded (GAP-050).
  const canRefund = useMemo(() => {
    if (!order) return false;
    // One waiting request at a time; an admin can still refund outright.
    if (hasPendingRefund(order) && !isAdmin()) return false;
    return order.status === 'completed' && order.payment.status === 'paid' && order.refundStatus !== 'full';
  }, [order, isAdmin]);

  // Check if payment can be updated
  const canUpdatePayment = useMemo(() => {
    if (!order) return false;
    if (order.status === 'cancelled' || order.payment.status === 'refunded') return false;
    // A finished sale is on the books; the server refuses anyone but an admin.
    return isAdmin() || order.status !== 'completed' || order.payment.status !== 'paid';
  }, [order, isAdmin]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-96">
        <Spinner size="lg" />
        <span className="ml-3 text-gray-500">Loading order details...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6">
        <Alert variant="error">
          Failed to load order: {error.message}
        </Alert>
        <Button variant="secondary" className="mt-4" onClick={() => router.back()}>
          <ArrowLeft className="w-4 h-4 mr-2" />
          Go Back
        </Button>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="p-6">
        <Alert variant="error">Order not found.</Alert>
        <Button variant="secondary" className="mt-4" onClick={() => router.back()}>
          <ArrowLeft className="w-4 h-4 mr-2" />
          Go Back
        </Button>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => router.push(listUrl)}
          >
            <ArrowLeft className="w-4 h-4 mr-1" />
            Sales
          </Button>
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-100 dark:bg-blue-900 rounded-lg">
              <ShoppingCart className="w-6 h-6 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                Order Details
              </h1>
              <p className="text-sm font-mono text-gray-500 dark:text-gray-400">
                {order.orderNumber}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(previous || next) && (
            <>
              <Button
                variant="outline"
                aria-label="Previous order"
                disabled={!previous}
                onClick={() => router.push(`/sales/${previous}`)}
              >
                <ChevronLeft className="w-5 h-5" />
              </Button>
              <Button
                variant="outline"
                aria-label="Next order"
                disabled={!next}
                onClick={() => router.push(`/sales/${next}`)}
              >
                <ChevronRight className="w-5 h-5" />
              </Button>
            </>
          )}
          <Button
            variant="secondary"
            onClick={() => refetch()}
          >
            <RefreshCw className="w-4 h-4 mr-2" />
            Refresh
          </Button>
          {/* A sale still waiting to sync has no order on the server to void. */}
          {canVoidOrder(order) && !order._id.startsWith('outbox-') && (
            <Button variant="secondary" onClick={() => setShowVoidModal(true)}>
              <Ban className="w-4 h-4 mr-2" />
              Void
            </Button>
          )}
          {canRefund && (
            <Button variant="secondary" onClick={() => setShowRefundModal(true)}>
              <RotateCcw className="w-4 h-4 mr-2" />
              {isAdmin() ? 'Refund' : 'Request Refund'}
            </Button>
          )}
          <Link href={`/sales/${orderId}/invoice`}>
            <Button variant="secondary">
              <FileText className="w-4 h-4 mr-2" />
              Invoice
            </Button>
          </Link>
          <Link href="/sales/new">
            <Button variant="secondary">
              <Plus className="w-4 h-4 mr-2" />
              New Sale
            </Button>
          </Link>
        </div>
      </div>

      <RefundRequests order={order} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column - Order Info & Items */}
        <div className="lg:col-span-2 space-y-6">
          {/* Status Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Order Status Card */}
            <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">Order Status</p>
              <Badge variant={getOrderStatusVariant(order.status)} size="lg">
                {order.status.charAt(0).toUpperCase() + order.status.slice(1)}
              </Badge>
              {canUpdateStatus && (
                <Button
                  size="lg"
                  fullWidth
                  className="mt-4 font-bold"
                  leftIcon={<RefreshCw className="w-5 h-5" />}
                  onClick={() => setShowStatusModal(true)}
                >
                  Update Status
                </Button>
              )}
            </div>

            {/* Payment Status Card */}
            <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">Payment Status</p>
              <Badge variant={getPaymentStatusVariant(order.payment.status)} size="lg">
                {PAYMENT_STATUS_OPTIONS.find((option) => option.value === order.payment.status)?.label ?? order.payment.status}
              </Badge>
              {canUpdatePayment && (
                <Button
                  size="lg"
                  variant="outline"
                  fullWidth
                  className="mt-4"
                  leftIcon={<CreditCard className="w-5 h-5" />}
                  onClick={() => setShowPaymentModal(true)}
                >
                  Update Payment
                </Button>
              )}
            </div>
          </div>

          {/* Order Items */}
          <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700">
            <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                Order Items ({order.items.length})
              </h3>
            </div>
            <div className="divide-y divide-gray-200 dark:divide-gray-700">
              {order.items.map((item, index) => (
                <div key={index} className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0 wrap-anywhere">
                    <p className="font-medium text-gray-900 dark:text-gray-100">
                      {isPopulatedOrderProduct(item.product)
                        ? item.product.name
                        : 'Product'}
                    </p>
                    <p className="text-sm text-gray-500">
                      {formatCurrency(item.unitPrice)} × {item.quantity}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-medium text-gray-900 dark:text-gray-100">
                      {formatCurrency(item.total)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Customer Information */}
          <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">
              Customer Information
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="flex items-start gap-3">
                <User className="mt-0.5 w-5 h-5 shrink-0 text-gray-400" />
                <div className="min-w-0 wrap-anywhere">
                  <p className="text-sm text-gray-500">Name</p>
                  <p className="font-medium text-gray-900 dark:text-gray-100">
                    {order.customer.name}
                  </p>
                </div>
              </div>
              {order.customer.phone && (
                <div className="flex items-start gap-3">
                  <Phone className="mt-0.5 w-5 h-5 shrink-0 text-gray-400" />
                  <div className="min-w-0 wrap-anywhere">
                    <p className="text-sm text-gray-500">Phone</p>
                    <p className="font-medium text-gray-900 dark:text-gray-100">
                      {formatPhoneDisplay(order.customer.phone)}
                    </p>
                  </div>
                </div>
              )}
              {order.customer.email && (
                <div className="flex items-start gap-3">
                  <Mail className="mt-0.5 w-5 h-5 shrink-0 text-gray-400" />
                  <div className="min-w-0 wrap-anywhere">
                    <p className="text-sm text-gray-500">Email</p>
                    <p className="font-medium text-gray-900 dark:text-gray-100">
                      {order.customer.email}
                    </p>
                  </div>
                </div>
              )}
              {order.customer.address && (
                <div className="flex items-start gap-3">
                  <MapPin className="mt-0.5 w-5 h-5 shrink-0 text-gray-400" />
                  <div className="min-w-0 wrap-anywhere">
                    <p className="text-sm text-gray-500">Address</p>
                    <p className="font-medium text-gray-900 dark:text-gray-100">
                      {order.customer.address}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column - Summary & Meta */}
        <div className="space-y-6">
          {/* Order Summary */}
          <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">
              Order Summary
            </h3>
            <div className="space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-600 dark:text-gray-400">Subtotal</span>
                <span className="text-gray-900 dark:text-gray-100">
                  {formatCurrency(order.subtotal)}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-600 dark:text-gray-400">
                  Tax ({order.tax.rate}%)
                </span>
                <span className="text-gray-900 dark:text-gray-100">
                  {formatCurrency(order.tax.amount)}
                </span>
              </div>
              {order.discount > 0 && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-600 dark:text-gray-400">Discount</span>
                  <span className="text-red-600 dark:text-red-400">
                    -{formatCurrency(order.discount)}
                  </span>
                </div>
              )}
              <hr className="border-gray-200 dark:border-gray-700" />
              <div className="flex items-center justify-between">
                <span className="text-lg font-semibold text-gray-900 dark:text-gray-100">Total</span>
                <span className="text-xl font-bold text-blue-600 dark:text-blue-400">
                  {formatCurrency(order.total)}
                </span>
              </div>
            </div>
          </div>

          {/* Payment Details */}
          <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                Payment Details
              </h3>
              {canUpdatePayment && (
                <Button variant="outline" size="sm" onClick={() => setShowPaymentModal(true)}>
                  <CreditCard className="w-4 h-4 mr-1" />
                  Update
                </Button>
              )}
            </div>
            <div className="space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-600 dark:text-gray-400">Method</span>
                <span className="text-gray-900 dark:text-gray-100">
                  {getPaymentMethodLabel(order.payment.method)}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-600 dark:text-gray-400">Amount Paid</span>
                <span className="text-gray-900 dark:text-gray-100">
                  {formatCurrency(order.payment.amountPaid)}
                </span>
              </div>
              {order.payment.change > 0 && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-600 dark:text-gray-400">Change</span>
                  <span className="text-green-600 dark:text-green-400">
                    {formatCurrency(order.payment.change)}
                  </span>
                </div>
              )}
              {order.payment.status !== 'paid' && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-600 dark:text-gray-400">Balance Due</span>
                  <span className="text-red-600 dark:text-red-400 font-medium">
                    {formatCurrency(Math.max(0, order.total - order.payment.amountPaid))}
                  </span>
                </div>
              )}
              {order.payment.paidAt && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-600 dark:text-gray-400">Paid At</span>
                  <span className="text-gray-900 dark:text-gray-100">
                    {formatDate(order.payment.paidAt)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {isAdmin() && <RecordHistory recordId={order._id} version={order.updatedAt} />}

          {(order.voids?.length ?? 0) > 0 && (
            <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-3">Voided</h3>
              <ul className="space-y-3 text-sm">
                {order.voids?.map((entry) => (
                  <li key={entry._id} className="border-t border-gray-200 dark:border-gray-700 pt-3 first:border-t-0 first:pt-0">
                    <p className="text-gray-900 dark:text-gray-100">
                      {entry.wholeOrder ? 'Whole order: ' : ''}
                      {entry.items.map((line) => `${line.quantity} x ${line.name}`).join(', ')}
                    </p>
                    <p className="text-gray-700 dark:text-gray-300">Reason: {entry.reason}</p>
                    <p className="text-xs text-gray-500">
                      {formatDate(entry.createdAt)}
                      {typeof entry.processedBy === 'object' ? ` by ${entry.processedBy.name}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Refunds (GAP-050) */}
          {(order.refunds?.length ?? 0) > 0 && (
            <div className="bg-white rounded-lg border border-gray-200 p-4">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-semibold text-black">Refunds</h3>
                <span className="text-sm font-medium text-black">
                  {order.refundStatus === 'full' ? 'Fully refunded' : 'Partially refunded'}
                </span>
              </div>
              <div className="space-y-3">
                {order.refunds?.map((refund) => (
                  <div key={refund._id} className="border-t border-gray-200 pt-3 first:border-t-0 first:pt-0">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-500">{formatDate(refund.createdAt)}</span>
                      <span className="font-medium text-black">{formatCurrency(refund.amount)}</span>
                    </div>
                    <ul className="mt-1 space-y-1 text-sm text-black">
                      {refund.items.map((line) => (
                        <li key={line.item} className="flex justify-between gap-2">
                          <span>{line.quantity} x {line.name}</span>
                          <span className="text-gray-500">
                            {line.disposition === 'sellable' ? 'Returned to stock' : 'Discarded'}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {refund.reason && <p className="mt-1 text-xs text-gray-500">{refund.reason}</p>}
                    {typeof refund.processedBy === 'object' && (
                      <p className="mt-1 text-xs text-gray-500">Recorded by {refund.processedBy.name}</p>
                    )}
                  </div>
                ))}
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-gray-200 pt-3 text-sm">
                <span className="text-gray-500">Total refunded</span>
                <span className="font-bold text-black">{formatCurrency(order.refundedAmount ?? 0)}</span>
              </div>
            </div>
          )}

          {/* Order Meta */}
          <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">
              Order Information
            </h3>
            <div className="space-y-3">
              <div className="flex items-start gap-3">
                <Hash className="mt-0.5 w-5 h-5 shrink-0 text-gray-400" />
                <div className="min-w-0 wrap-anywhere">
                  <p className="text-sm text-gray-500">Order Number</p>
                  <p className="font-mono font-medium text-gray-900 dark:text-gray-100">
                    {order.orderNumber}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Building className="mt-0.5 w-5 h-5 shrink-0 text-gray-400" />
                <div className="min-w-0 wrap-anywhere">
                  <p className="text-sm text-gray-500">Branch</p>
                  <p className="font-medium text-gray-900 dark:text-gray-100">
                    {isPopulatedOrderBranch(order.branch) ? order.branch.name : '-'}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Calendar className="mt-0.5 w-5 h-5 shrink-0 text-gray-400" />
                <div className="min-w-0 wrap-anywhere">
                  <p className="text-sm text-gray-500">Created</p>
                  <p className="text-gray-900 dark:text-gray-100">
                    {formatDate(order.createdAt)}
                  </p>
                </div>
              </div>
              {isPopulatedOrderUser(order.processedBy) && (
                <div className="flex items-start gap-3">
                  <User className="mt-0.5 w-5 h-5 shrink-0 text-gray-400" />
                  <div className="min-w-0 wrap-anywhere">
                    <p className="text-sm text-gray-500">Processed By</p>
                    <p className="text-gray-900 dark:text-gray-100">
                      {order.processedBy.name}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Modals */}
      <UpdateStatusModal
        isOpen={showStatusModal}
        onClose={() => setShowStatusModal(false)}
        order={order}
      />

      {showPaymentModal && (
        <UpdatePaymentModal
          isOpen
          onClose={() => setShowPaymentModal(false)}
          order={order}
        />
      )}

      <VoidOrderModal isOpen={showVoidModal} onClose={() => setShowVoidModal(false)} order={order} />

      <RefundOrderModal
        isOpen={showRefundModal}
        onClose={() => setShowRefundModal(false)}
        order={order}
      />
    </div>
  );
}
