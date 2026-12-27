import Branch from '../models/Branch.js';
import SalesOrder from '../models/SalesOrder.js';
import { roundCurrency } from './currency.js';
import { calendarDay } from './reportingPeriod.js';

/**
 * What counts as a sale, and when. Every screen that shows sales reads it from
 * here, so two of them cannot disagree about the same day.
 *
 * A sale is a completed order with nothing left to pay. An order totalling 0 is
 * included by its total, because one that received 0 is stored as unpaid. An
 * order with a refund was a sale whatever its payment says now.
 */
export const SETTLED = {
  status: 'completed',
  $or: [{ 'payment.status': { $in: ['paid', 'refunded'] } }, { total: 0 }, { refundedAmount: { $gt: 0 } }],
};

/** The same rule for an order already in memory. */
const isSettled = (order) =>
  order.status === 'completed' &&
  (['paid', 'refunded'].includes(order.payment.status) || order.total === 0 || order.refundedAmount > 0);

/** When the goods were handed over and the money was in, whichever came last. */
const soldAt = (order) => new Date(Math.max(order.completedAt ?? order.createdAt, order.payment.paidAt ?? 0));
const SOLD_AT = { $max: [{ $ifNull: ['$completedAt', '$createdAt'] }, '$payment.paidAt'] };

const within = (range, path) =>
  range ? Object.entries(range).map(([operator, value]) => ({ [operator]: [path, value] })) : [];

/**
 * Sales less refunds over a period, for the dashboard and the sales page.
 *
 * @param {object} scope - Extra filter, e.g. one branch.
 * @param {object|null} [range] - A date filter as `createdAtRange` builds it; all time when null.
 */
export const netSales = async (scope, range = null) => {
  const [[sold], [refunded]] = await Promise.all([
    SalesOrder.aggregate([
      { $match: { ...scope, ...SETTLED, $expr: { $and: within(range, SOLD_AT) } } },
      { $group: { _id: null, orders: { $sum: 1 }, amount: { $sum: '$total' } } },
    ]),
    SalesOrder.aggregate([
      { $match: { ...scope, status: 'completed', refunds: { $ne: [] } } },
      { $unwind: '$refunds' },
      { $match: { $expr: { $and: within(range, '$refunds.createdAt') } } },
      { $group: { _id: '$_id', amount: { $sum: '$refunds.amount' } } },
      { $group: { _id: null, orders: { $sum: 1 }, amount: { $sum: '$amount' } } },
    ]),
  ]);
  return {
    orders: sold?.orders ?? 0,
    net: roundCurrency((sold?.amount ?? 0) - (refunded?.amount ?? 0)),
    refunds: { orders: refunded?.orders ?? 0, amount: roundCurrency(refunded?.amount ?? 0) },
  };
};

const emptyLine = () => ({ orders: 0, units: 0, sales: 0, refunds: 0, vat: 0, cost: 0, unitsWithoutCost: 0, profitUnknown: 0 });

const add = (line, amounts) => {
  for (const [field, value] of Object.entries(amounts)) line[field] += value;
};

/** Rounded once, at the end, so centavos cannot drift over a long period. */
const finish = ({ sales, refunds, vat, cost, profitUnknown, ...line }) => ({
  ...line,
  sales: roundCurrency(sales),
  refunds: roundCurrency(refunds),
  net: roundCurrency(sales - refunds),
  vat: roundCurrency(vat),
  cost: roundCurrency(cost),
  profitUnknown: roundCurrency(profitUnknown),
  profit: roundCurrency(sales - refunds - vat - cost - profitUnknown),
});

/**
 * What a line brings in that cannot be called profit: a part that is not in
 * the catalogue, with no cost on record. Counting it as costing nothing would
 * report the whole price as profit.
 */
const unknownProfit = (item, amount) => (item?.unlistedPart && !(item.unitCost > 0) ? amount : 0);

const unitsOf = (lines) => lines.reduce((sum, { quantity }) => sum + quantity, 0);

/** What one line of a sale adds. Order discount and VAT are shared out by value. */
const soldLine = (order, item) => {
  const share = order.subtotal > 0 ? item.total / order.subtotal : 0;
  return {
    units: item.quantity,
    sales: order.total * share,
    vat: (order.tax?.amount ?? 0) * share,
    cost: item.quantity * (item.unitCost ?? 0),
    unitsWithoutCost: item.unitCost > 0 ? 0 : item.quantity,
    profitUnknown: unknownProfit(item, (order.total - (order.tax?.amount ?? 0)) * share),
  };
};

/** What one refunded line takes off. Its cost comes back only if the item did. */
const refundedLine = (order, line) => {
  const item = order.items.find(({ _id }) => String(_id) === String(line.item));
  const vat = order.total > 0 ? -(line.amount * (order.tax?.amount ?? 0)) / order.total : 0;
  return {
    units: -line.quantity,
    refunds: line.amount,
    vat,
    profitUnknown: unknownProfit(item, -line.amount - vat),
    cost: line.disposition === 'sellable' ? -line.quantity * (item?.unitCost ?? 0) : 0,
  };
};

/** Whether a sold line, or the line a refund points at, is a part that is not in the catalogue. */
const isUnlisted = (order, line) =>
  line.item ? order.items.some((item) => item.unlistedPart && String(item._id) === String(line.item)) : Boolean(line.unlistedPart);

/** Every calendar day of a range, so a day with no sales still has a row. */
const daysBetween = (startDate, endDate) => {
  const days = [];
  for (let at = Date.parse(startDate); at <= Date.parse(endDate); at += 86_400_000) {
    days.push(new Date(at).toISOString().slice(0, 10));
  }
  return days;
};

/** Rows listed at most. The totals always cover every order. */
const LISTED_ORDERS = 500;

/**
 * Sales of a period by branch, day, item, seller and payment method, with
 * unpaid, open and cancelled orders kept apart from them.
 *
 * ponytail: adds up in memory, one pass over the period's orders. Fine for a
 * year of a few branches; move the sums into the database if it gets slow.
 *
 * @param {{ branch?: string|null, startDate: string, endDate: string, range: object }} options
 *   Calendar dates, both included, and the same period as instants.
 */
export const buildSalesReport = async ({ branch, startDate, endDate, range }) => {
  const scope = branch ? { branch } : {};
  const [orders, branches] = await Promise.all([
    SalesOrder.find({
      ...scope,
      $or: [{ createdAt: range }, { completedAt: range }, { 'payment.paidAt': range }, { 'refunds.createdAt': range }],
    })
      .select('+items.unitCost')
      .populate('processedBy', 'name')
      .lean(),
    Branch.find(branch ? { _id: branch } : {}).select('name isActive').sort({ name: 1 }).lean(),
  ]);

  const inRange = (date) => Boolean(date) && date >= range.$gte && date < range.$lt;
  const totals = emptyLine();
  const groups = { branches: new Map(), days: new Map(), products: new Map(), staff: new Map(), methods: new Map(), unlistedParts: new Map() };
  const lineIn = (group, key, label) => {
    if (!groups[group].has(key)) groups[group].set(key, { ...label, ...emptyLine() });
    return groups[group].get(key);
  };
  for (const { _id, name, isActive } of branches) {
    if (isActive || branch) lineIn('branches', String(_id), { _id, name });
  }
  for (const date of daysBetween(startDate, endDate)) lineIn('days', date, { date });
  const branchNames = new Map(branches.map(({ _id, name }) => [String(_id), name]));

  const outside = {
    unpaid: { orders: 0, units: 0, amount: 0, owed: 0 },
    open: { orders: 0, units: 0, amount: 0, owed: 0 },
    cancelled: { orders: 0, units: 0, amount: 0, owed: 0 },
  };
  const listed = [];

  for (const order of orders) {
    const branchName = branchNames.get(String(order.branch)) ?? 'Unknown';
    const list = (kind, at, units, amount) =>
      listed.push({ _id: order._id, kind, at, orderNumber: order.orderNumber, branch: branchName, customer: order.customer?.name, units, amount });

    const book = (at, lines, isSale) => {
      const seller = order.processedBy;
      const targets = [
        totals,
        lineIn('branches', String(order.branch), { _id: order.branch, name: branchName }),
        lineIn('days', calendarDay(at), { date: calendarDay(at) }),
        lineIn('staff', String(seller?._id), { _id: seller?._id, name: seller?.name ?? 'Unknown' }),
        lineIn('methods', order.payment.method, { name: order.payment.method }),
      ];
      if (isSale) for (const line of targets) line.orders += 1;
      const seen = new Set();
      for (const { product, amounts } of lines) {
        const key = String(product.product);
        const rows = [[key, lineIn('products', key, { _id: product.product, name: product.name })]];
        if (isUnlisted(order, product)) {
          rows.push(['parts', lineIn('unlistedParts', String(order.branch), { _id: order.branch, name: branchName })]);
        }
        for (const [id, row] of rows) {
          if (isSale && !seen.has(id)) row.orders += 1;
          seen.add(id);
        }
        for (const line of [...targets, ...rows.map(([, row]) => row)]) add(line, amounts);
      }
    };

    if (isSettled(order)) {
      const at = soldAt(order);
      if (inRange(at)) {
        book(at, order.items.map((item) => ({ product: item, amounts: soldLine(order, item) })), true);
        list('sale', at, unitsOf(order.items), order.total);
      }
      for (const refund of order.refunds ?? []) {
        if (!inRange(refund.createdAt)) continue;
        book(refund.createdAt, refund.items.map((line) => ({ product: line, amounts: refundedLine(order, line) })), false);
        list('refund', refund.createdAt, -unitsOf(refund.items), -refund.amount);
      }
      continue;
    }

    const kind = { completed: 'unpaid', cancelled: 'cancelled' }[order.status] ?? 'open';
    const at = kind === 'unpaid' ? (order.completedAt ?? order.createdAt) : order.createdAt;
    if (!inRange(at)) continue;
    const sum = outside[kind];
    sum.orders += 1;
    sum.units += unitsOf(order.items);
    sum.amount = roundCurrency(sum.amount + order.total);
    if (kind !== 'cancelled') sum.owed = roundCurrency(sum.owed + Math.max(order.total - order.payment.amountPaid, 0));
    list(kind, at, unitsOf(order.items), order.total);
  }

  const rows = (group) => [...groups[group].values()].map(finish);
  const byName = (a, b) => a.name.localeCompare(b.name);
  return {
    startDate,
    endDate,
    totals: finish(totals),
    branches: rows('branches').sort(byName),
    days: rows('days').sort((a, b) => a.date.localeCompare(b.date)),
    products: rows('products').sort((a, b) => b.units - a.units || byName(a, b)),
    staff: rows('staff').sort((a, b) => b.net - a.net || byName(a, b)),
    unlistedParts: rows('unlistedParts').sort(byName),
    methods: rows('methods').sort((a, b) => b.net - a.net || byName(a, b)),
    ...outside,
    orders: listed.sort((a, b) => b.at - a.at).slice(0, LISTED_ORDERS),
    ordersNotListed: Math.max(listed.length - LISTED_ORDERS, 0),
  };
};
