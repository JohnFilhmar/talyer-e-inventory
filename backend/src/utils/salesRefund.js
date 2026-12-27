import Stock from '../models/Stock.js';
import Transaction from '../models/Transaction.js';
import { roundCurrency, sumCurrency } from './currency.js';
import { closeDiscardedPieces } from './partPieces.js';
import { createMovementWithOldQuantity, MOVEMENT_TYPES } from './stockMovement.js';

/** What happens to a returned item: back on the shelf, or written off. */
export const REFUND_DISPOSITIONS = ['sellable', 'discarded'];

const refusal = (message) => Object.assign(new Error(message), { statusCode: 400 });

/**
 * Work out a refund without recording it: which units, for how much. Refuses
 * anything that could not be refunded right now.
 *
 * The amount is computed here, never taken from the caller. Each line is
 * refunded at its share of what the customer actually paid: the line's unit
 * price after its own discount, scaled by the order's total over its subtotal,
 * which carries the order's VAT and order-level discount on whichever basis the
 * order was written with. A refund that returns everything still unrefunded
 * takes the exact remainder instead, so rounding never strands a centavo.
 *
 * @param {import('mongoose').Document} order a hydrated SalesOrder
 * @param {Array<{ itemId: string, quantity: number, disposition: string }>} items
 * @returns {{ lines: object[], amount: number, everythingReturned: boolean }}
 */
const planRefund = (order, items) => {
  if (order.status !== 'completed') {
    throw refusal('Only completed orders can be refunded');
  }
  if (!['paid', 'refunded'].includes(order.payment.status) || order.refundStatus === 'full') {
    throw refusal(
      order.refundStatus === 'full'
        ? 'This order has already been fully refunded'
        : 'Only paid orders can be refunded; record the payment first'
    );
  }

  const alreadyReturned = new Map();
  for (const refund of order.refunds) {
    for (const line of refund.items) {
      const key = String(line.item);
      alreadyReturned.set(key, (alreadyReturned.get(key) || 0) + line.quantity);
    }
  }

  const factor = order.subtotal > 0 ? order.total / order.subtotal : 0;
  const lines = [];
  const requested = new Map();

  for (const { itemId, quantity, disposition } of items) {
    const item = order.items.id(itemId);
    if (!item) throw refusal(`Item ${itemId} is not on this order`);

    const key = String(item._id);
    const total = (requested.get(key) || 0) + quantity;
    const remaining = item.quantity - (alreadyReturned.get(key) || 0);
    if (total > remaining) {
      throw refusal(`Only ${remaining} of ${item.name} can still be refunded`);
    }
    requested.set(key, total);

    lines.push({
      item: item._id,
      product: item.product,
      name: item.name,
      quantity,
      disposition,
      amount: roundCurrency((item.total / item.quantity) * quantity * factor),
    });
  }

  const everythingReturned = order.items.every(
    (item) => (alreadyReturned.get(String(item._id)) || 0) + (requested.get(String(item._id)) || 0) >= item.quantity
  );
  const remainder = roundCurrency(order.total - (order.refundedAmount || 0));
  const amount = everythingReturned ? remainder : Math.min(sumCurrency(lines.map((l) => l.amount)), remainder);
  return { lines, amount, everythingReturned };
};

/**
 * Refund some or all of a completed, paid sales order (GAP-050).
 *
 * Sellable items go back into the branch's stock with a `sale_return` movement;
 * discarded ones are recorded on the refund and touch no stock. Every refund
 * writes a `refund` transaction against the branch that made the sale.
 *
 * The refund route runs this inside a transaction (GAP-046), so the order, the
 * stock and the ledger commit together and a racing refund is re-run against
 * the committed order. The forced version check on the order save is kept for
 * callers outside a transaction: two refunds loaded from one version cannot
 * both claim the same units, and the loser fails with a VersionError before it
 * has returned any stock or written any money.
 *
 * @param {import('mongoose').Document} order a hydrated SalesOrder
 * @param {{ items: Array<{ itemId: string, quantity: number, disposition: string }>, reason?: string }} request
 * @param {{ _id: unknown }} user
 * @returns {Promise<object>} the refund entry that was recorded
 */
export const refundSalesOrder = async (order, { items, reason }, user) => {
  const { lines, amount, everythingReturned } = planRefund(order, items);

  // Resolve every stock row before anything is written, so a missing one is a
  // clean 400 rather than a half-applied refund.
  const restock = [];
  // One document per product: two refunded lines of the same product each saved
  // their own return over the other.
  const rows = new Map();
  for (const line of lines.filter((l) => l.disposition === 'sellable')) {
    const key = String(line.product);
    if (!rows.has(key)) rows.set(key, await Stock.findOne({ product: line.product, branch: order.branch }));
    const stock = rows.get(key);
    if (!stock) throw refusal(`${line.name} has no stock record at this branch to return it to`);
    restock.push({ stock, line });
  }

  order.refunds.push({ items: lines, amount, reason, processedBy: user._id });
  order.refundedAmount = roundCurrency((order.refundedAmount || 0) + amount);
  order.refundStatus = everythingReturned ? 'full' : 'partial';
  order.increment();
  await order.save();
  const entry = order.refunds[order.refunds.length - 1];

  for (const { stock, line } of restock) {
    const oldQuantity = stock.quantity;
    stock.quantity += line.quantity;
    await stock.save();
    await createMovementWithOldQuantity(stock, oldQuantity, {
      type: MOVEMENT_TYPES.SALE_RETURN,
      reference: { type: 'SalesOrder', id: order._id },
      notes: `Refund on ${order.orderNumber}`,
      performedBy: user._id,
    });
  }

  const discarded = lines.filter((line) => line.disposition === 'discarded');
  await closeDiscardedPieces(discarded.map((line) => line.product), reason, user);

  await Transaction.create({
    type: 'refund',
    branch: order.branch,
    amount,
    paymentMethod: order.payment.method,
    reference: { model: 'SalesOrder', id: order._id },
    description: `Refund on ${order.orderNumber}${reason ? `: ${reason}` : ''}`.slice(0, 500),
    processedBy: user._id,
  });

  return entry;
};

const waiting = (order) => order.refundRequests.find((request) => request.status === 'pending');

/**
 * Ask an admin to refund part or all of an order. Nothing moves yet: no money,
 * no stock. One request may wait per order, so two cannot claim the same units.
 *
 * @param {import('mongoose').Document} order
 * @param {{ items: Array<{ itemId: string, quantity: number, disposition: string }>, reason?: string }} request
 * @param {{ _id: unknown }} user
 * @returns {Promise<object>} the request that was recorded
 */
export const requestRefund = async (order, { items, reason }, user) => {
  if (!reason) throw refusal('Give a reason, so an admin can decide');
  if (waiting(order)) throw refusal('A refund on this order is already waiting for an admin');
  const { lines, amount } = planRefund(order, items);
  order.refundRequests.push({ items: lines, amount, reason, requestedBy: user._id });
  await order.save();
  return order.refundRequests.at(-1);
};

/**
 * Approve or reject a waiting refund request. Approving records the refund
 * itself, worked out again against the order as it is now, and is refused when
 * those units have since been refunded.
 *
 * @param {import('mongoose').Document} order
 * @param {{ requestId: string, approve: boolean, note?: string }} review
 * @param {{ _id: unknown }} admin
 */
export const reviewRefundRequest = async (order, { requestId, approve, note }, admin) => {
  const request = order.refundRequests.id(requestId);
  if (!request) throw Object.assign(refusal('That refund request is not on this order'), { statusCode: 404 });
  if (request.status !== 'pending') throw refusal(`This request was already ${request.status}`);
  if (!approve && !note) throw refusal('Say why the refund is rejected');

  request.status = approve ? 'approved' : 'rejected';
  request.reviewedBy = admin._id;
  request.reviewedAt = new Date();
  request.reviewNote = note;
  if (!approve) {
    await order.save();
    return;
  }
  const items = request.items.map((line) => ({
    itemId: line.item, quantity: line.quantity, disposition: line.disposition,
  }));
  await refundSalesOrder(order, { items, reason: request.reason }, admin);
};
