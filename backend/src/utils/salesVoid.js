import Stock from '../models/Stock.js';
import Transaction from '../models/Transaction.js';
import { roundCurrency, sumCurrency } from './currency.js';
import { completeSalesOrder, recordSaleTransaction } from './salesCompletion.js';
import { createMovementWithOldQuantity, MOVEMENT_TYPES } from './stockMovement.js';

const refusal = (message) => Object.assign(new Error(message), { statusCode: 400 });

/**
 * Give an order's units back to the branch. A completed order already took them
 * off the shelf, so they return to stock; any other order only reserved them.
 *
 * @param {import('mongoose').Document} order
 * @param {Array<{ product: unknown, quantity: number }>} lines
 * @param {string} notes - Goes on the stock history entry.
 * @param {{ _id: unknown }} user
 */
export const giveBackStock = async (order, lines, notes, user) => {
  const wasDeducted = order.status === 'completed';
  for (const line of lines) {
    // Read per line, after the previous line was saved: an order can list one
    // product twice, and two copies of its row would overwrite each other.
    const stock = await Stock.findOne({ product: line.product, branch: order.branch });
    if (!stock) {
      if (wasDeducted) throw refusal('A product on this order has no stock record at this branch to return it to');
      continue;
    }
    const oldQuantity = stock.quantity;
    if (wasDeducted) {
      stock.quantity += line.quantity;
      await stock.save();
    } else {
      await stock.releaseReservedStock(line.quantity);
    }
    await createMovementWithOldQuantity(stock, oldQuantity, {
      type: wasDeducted ? MOVEMENT_TYPES.SALE_RETURN : MOVEMENT_TYPES.SALE_CANCEL,
      reference: { type: 'SalesOrder', id: order._id },
      notes,
      performedBy: user._id,
    });
  }
};

/**
 * Void part or all of an order that is not both completed and paid; after that
 * the money is in, and it is a refund.
 *
 * Voiding units lowers or removes their lines, gives the stock back and keeps a
 * record of what, why and who. Voiding everything cancels the order and leaves
 * its lines as they were, so it still shows what was ordered. A void may not
 * leave the customer having paid more than the order costs: that would be
 * change nobody was told to hand over.
 *
 * Runs inside the route's transaction.
 *
 * @param {import('mongoose').Document} order
 * @param {{ items?: Array<{ itemId: string, quantity: number }>, reason: string }} request
 *   No items means the whole order.
 * @param {{ _id: unknown }} user
 */
export const voidSalesOrder = async (order, { items, reason }, user) => {
  if (order.status === 'cancelled') throw refusal('This order is already cancelled');
  if (order.status === 'completed' && ['paid', 'refunded'].includes(order.payment.status)) {
    throw refusal('This order is completed and paid. Record a refund instead');
  }
  // A payment lowered after the sale was booked leaves its income on the books;
  // only a refund takes that back out.
  if (await Transaction.exists({ 'reference.model': 'SalesOrder', 'reference.id': order._id, type: 'sale' })) {
    throw refusal('The payment for this order is already recorded. Record a refund instead');
  }
  if (order.refunds.length > 0) throw refusal('This order has refunds, so it can no longer be voided');

  const requested = new Map();
  for (const { itemId, quantity } of items ?? order.items.map((i) => ({ itemId: i._id, quantity: i.quantity }))) {
    const item = order.items.id(itemId);
    if (!item) throw refusal('That item is not on this order');
    const total = (requested.get(String(item._id)) ?? 0) + quantity;
    if (total > item.quantity) throw refusal(`Only ${item.quantity} of ${item.name} can be voided`);
    requested.set(String(item._id), total);
  }

  const lines = order.items
    .filter((item) => requested.has(String(item._id)))
    .map((item) => ({
      product: item.product,
      sku: item.sku,
      name: item.name,
      quantity: requested.get(String(item._id)),
      unitPrice: item.unitPrice,
    }));
  const wholeOrder = order.items.every((item) => requested.get(String(item._id)) === item.quantity);

  if (wholeOrder) {
    if (order.payment.amountPaid > 0) {
      throw refusal(paidMessage(order));
    }
  } else {
    for (const [itemId, quantity] of requested) {
      const item = order.items.id(itemId);
      const left = item.quantity - quantity;
      if (left === 0) {
        order.items.pull(item._id);
      } else {
        // The line's discount covered all its units, so it shrinks with them.
        item.discount = roundCurrency(((item.discount || 0) * left) / item.quantity);
        item.quantity = left;
      }
    }
    const subtotal = sumCurrency(order.items.map((i) => roundCurrency(i.quantity * i.unitPrice - (i.discount || 0))));
    order.discount = Math.min(order.discount || 0, subtotal);
  }

  order.voids.push({ items: lines, wholeOrder, reason, processedBy: user._id });
  await giveBackStock(order, lines, `Void on ${order.orderNumber}: ${reason}`.slice(0, 500), user);
  if (wholeOrder) order.status = 'cancelled';
  await order.save();

  if (wholeOrder) return;
  if (order.payment.amountPaid > order.total) {
    throw refusal(
      `The customer has paid ${order.payment.amountPaid}, more than the ${order.total} left after this void. Return the difference and lower the amount paid first`
    );
  }
  // The void may have brought the total down to what was already paid, which
  // finishes the sale just as a payment would.
  if (order.payment.status === 'paid') {
    const justCompleted = await completeSalesOrder(order, user);
    if (!justCompleted) await recordSaleTransaction(order, user);
    await order.save();
  }
};

/**
 * Why an order holding money cannot be cancelled, and what to do instead.
 *
 * @param {import('mongoose').Document} order
 */
export const paidMessage = (order) =>
  `${order.payment.amountPaid} has been paid on this order. Return it to the customer and set the amount paid to 0, then cancel`;
