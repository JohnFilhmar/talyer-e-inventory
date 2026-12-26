'use client';

import React, { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/hooks/useAuth';
import { useReviewRefund } from '@/hooks/useSales';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { personName, type RefundRequest, type SalesOrder } from '@/types/sales';
import { formatCurrency, formatDateTime } from '@/types/service';

/** Approve or reject buttons. Rejecting asks why first, so the salesperson can tell the customer. */
function ReviewActions({ orderId, request }: { orderId: string; request: RefundRequest }) {
  const [isRejecting, setIsRejecting] = useState(false);
  const [note, setNote] = useState('');
  const review = useReviewRefund();
  const decide = (decision: 'approved' | 'rejected') =>
    review.mutate({ orderId, requestId: request._id, decision, note: note.trim() || undefined });

  return (
    <div className="space-y-3">
      {review.error && <Alert variant="error">{apiErrorMessage(review.error, 'The decision was not saved.')}</Alert>}
      {isRejecting ? (
        <>
          <label className="block text-sm font-medium text-black">
            Why is it rejected?
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={500}
              rows={2}
              className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base focus:border-yellow-400 focus:outline-none"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" disabled={!note.trim()} isLoading={review.isPending} onClick={() => decide('rejected')}>
              Reject refund
            </Button>
            <Button variant="outline" disabled={review.isPending} onClick={() => setIsRejecting(false)}>Back</Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" isLoading={review.isPending} onClick={() => decide('approved')}>
            Approve {formatCurrency(request.amount)} refund
          </Button>
          <Button variant="outline" disabled={review.isPending} onClick={() => setIsRejecting(true)}>Reject</Button>
        </div>
      )}
    </div>
  );
}

/**
 * Refunds asked for on a sale and still waiting, or turned down. Admins decide
 * here. Approved ones are left out: they are listed with the sale's refunds.
 */
export const RefundRequests: React.FC<{ order: SalesOrder }> = ({ order }) => {
  const { isAdmin } = useAuth();
  const requests = (order.refundRequests ?? []).filter(({ status }) => status !== 'approved').reverse();

  return requests.map((request) => {
    const isPending = request.status === 'pending';
    return (
      <section
        key={request._id}
        className={`space-y-3 rounded-lg border p-4 text-sm text-gray-700 wrap-anywhere ${isPending ? 'border-yellow-400 bg-yellow-50' : 'border-gray-200 bg-white'}`}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h2 className="text-lg font-semibold text-black">
            {isPending ? 'Refund waiting for an admin' : 'Refund rejected'}
          </h2>
          <span className="text-lg font-bold text-black">{formatCurrency(request.amount)}</span>
        </div>
        <ul>
          {request.items.map((line, index) => (
            <li key={index}>
              {line.quantity} x {line.name}, {line.disposition === 'sellable' ? 'return to stock' : 'discard'}
            </li>
          ))}
        </ul>
        <p>Reason: {request.reason}</p>
        <p className="text-gray-500">Asked by {personName(request.requestedBy)}, {formatDateTime(request.createdAt)}</p>
        {!isPending && (
          <p>
            Rejected by {personName(request.reviewedBy)}
            {request.reviewedAt && `, ${formatDateTime(request.reviewedAt)}`}: {request.reviewNote}
          </p>
        )}
        {isPending &&
          (isAdmin() ? (
            <ReviewActions orderId={order._id} request={request} />
          ) : (
            <p className="font-medium text-black">Do not give the money back until an admin approves.</p>
          ))}
      </section>
    );
  });
};

export default RefundRequests;
