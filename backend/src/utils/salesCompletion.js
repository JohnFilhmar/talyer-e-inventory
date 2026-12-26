import Stock from '../models/Stock.js';
import Transaction from '../models/Transaction.js';
import { roundCurrency } from './currency.js';
import { createMovementWithOldQuantity, MOVEMENT_TYPES } from './stockMovement.js';

/**
 * Completing a sales order is the single point where a sale becomes real:
 * stock leaves inventory, the movement ledger records why, and the money is
 * written to the transaction log.
 *
 * It lives here because three paths now reach it — creating an order that is
 * already paid in full, marking an existing order complete, and recording a
 * payment that settles the balance. None of these are Mongoose hooks, so a
 * fourth path that forgets to call this would silently sell stock that the
 * system still believes is on the shelf.
 *
 * The caller is responsible for saving the order afterwards; this mutates the
 * document but does not persist it, so the caller can batch it with its own
 * changes in one save.
 *
 * @param {import('mongoose').Document} order A SalesOrder document.
 * @param {import('mongoose').Document} user  The acting user, for the audit trail.
 * @returns {Promise<boolean>} true if this call performed the completion.
 */
export const completeSalesOrder = async (order, user) => {
  // Idempotency guard. Completing twice would deduct the stock twice and write
  // a second transaction for money that was only received once — and with three
  // callers, a double call is a question of when, not whether.
  if (order.status === 'completed') return false;

  // Resolve every row before deducting any. A missing row used to be skipped
  // silently, so an order completed, was marked paid and wrote a Transaction
  // while deducting nothing: revenue booked for goods that never left the
  // shelf, with a ledger that looks internally consistent. Refuse instead, and
  // refuse before the first deduction so a later missing row cannot leave the
  // order half-deducted.
  const deductions = [];
  // One document per product. An order can list a product on two lines, and two
  // separately loaded copies of the same row each saved their own deduction
  // over the other: 10 in stock, lines of 2 and 3, and the row ended at 7.
  const rows = new Map();
  for (const item of order.items) {
    const key = String(item.product?._id ?? item.product);
    if (!rows.has(key)) rows.set(key, await Stock.findOne({ product: item.product, branch: order.branch }));
    const stock = rows.get(key);
    if (!stock) {
      throw Object.assign(
        new Error(
          `Cannot complete order ${order.orderNumber}: no stock record for product ${item.product} at this branch`
        ),
        { statusCode: 400 }
      );
    }
    // Kept for profit reports; see the note on the field.
    item.unitCost = stock.costPrice;
    deductions.push({ stock, quantity: item.quantity });
  }

  for (const { stock, quantity: itemQuantity } of deductions) {
    const oldQuantity = stock.quantity;
    // deductStock also releases the reservation taken at order creation, so
    // the reserved count does not leak.
    await stock.deductStock(itemQuantity, { allowNegative: order.negativeStockAllowed === true });

    await createMovementWithOldQuantity(stock, oldQuantity, {
      type: MOVEMENT_TYPES.SALE,
      reference: { type: 'SalesOrder', id: order._id },
      notes: `Sale order ${order.orderNumber}`,
      performedBy: user._id,
    });
  }

  // Only money actually received is recorded. An order completed while still
  // unpaid (goods released on account) produces no transaction — one is written
  // when the payment lands, by the payment path.
  if (order.payment.status === 'paid') {
    await recordSaleTransaction(order, user);
  }

  order.status = 'completed';
  order.completedAt = new Date();
  return true;
};

/**
 * Writes the cash-flow record for a completed, paid sale.
 *
 * Guarded against duplicates by reference, because the completion path and the
 * payment path can both reach a state where the order is complete and paid —
 * completing an unpaid order and then paying it must not write a second row for
 * the same sale.
 *
 * @param {import('mongoose').Document} order
 * @param {import('mongoose').Document} user
 * @returns {Promise<boolean>} true if a transaction was written.
 */
export const recordSaleTransaction = async (order, user) => {
  const existing = await Transaction.findOne({
    'reference.model': 'SalesOrder',
    'reference.id': order._id,
    type: 'sale',
  });
  if (existing) return false;

  // The transaction number is allocated by Transaction's validate hook, in the
  // documented `TXN-YYYYMM-NNNNNN` format. It was built here from a document
  // count plus a timestamp, which raced and did not match the format.
  await Transaction.create({
    type: 'sale',
    branch: order.branch,
    // Rounded again at the ledger boundary. The order total is already exact,
    // and an order written before GAP-041 is not.
    amount: roundCurrency(order.total),
    paymentMethod: order.payment.method,
    reference: { model: 'SalesOrder', id: order._id },
    description: `Sales Order ${order.orderNumber}`,
    processedBy: user._id,
  });

  return true;
};
