import request from 'supertest';
import express from 'express';
import mongoose from 'mongoose';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin, createTestMechanic, createTestSalesperson } from './setup/testHelpers.js';
import Branch from '../src/models/Branch.js';
import Category from '../src/models/Category.js';
import Product from '../src/models/Product.js';
import SalesOrder from '../src/models/SalesOrder.js';
import Stock from '../src/models/Stock.js';
import reportRoutes from '../src/routes/reportRoutes.js';
import salesRoutes from '../src/routes/salesRoutes.js';

const app = express();
app.use(express.json());
app.use('/api/reports', reportRoutes);
app.use('/api/sales', salesRoutes);
app.use((err, req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message }));

let admin;
let seller;
let main;
let second;
let gasket;
let shoe;

const manila = (text) => new Date(`${text}:00+08:00`);
const send = (method, path, body, as = admin) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${as.token}`).send(body);
const report = async (query) => (await send('get', `/reports/sales?${query}`)).body.data;
const WEEK = 'startDate=2026-12-14&endDate=2026-12-20';

const makeBranch = (name, code) =>
  Branch.create({
    name, code,
    address: { street: '1 St', city: 'City', province: 'Province', postalCode: '1000', country: 'Philippines' },
    contact: { phone: '123-456-7890', email: `${code.toLowerCase()}@branch.com` },
  });

let sequence = 0;
/** An order as it would sit in the database, with the dates the test needs. */
const order = async ({ branch = main, lines, paid, status = 'completed', at, paidAt, refunds, method = 'cash', ...rest }) => {
  const doc = await SalesOrder.create({
    orderNumber: `SO-T-${(sequence += 1)}`, branch: branch._id, customer: { name: 'Ana' }, processedBy: seller.user._id,
    items: lines.map(([product, quantity, unitPrice, unitCost]) => ({
      product: product._id, sku: product.sku, name: product.name, quantity, unitPrice, unitCost, total: 0,
    })),
    subtotal: 0, total: 0, payment: { method, amountPaid: paid }, status, ...rest,
  });
  const set = { createdAt: manila(at) };
  if (status === 'completed') set.completedAt = manila(at);
  if (doc.payment.paidAt) set['payment.paidAt'] = manila(paidAt ?? at);
  if (refunds) {
    set.refunds = refunds.map(({ on, line = 0, quantity, amount, disposition }) => ({
      _id: new mongoose.Types.ObjectId(), amount, processedBy: admin.user._id, createdAt: manila(on),
      items: [{ item: doc.items[line]._id, product: doc.items[line].product, name: doc.items[line].name, quantity, amount, disposition }],
    }));
    set.refundedAmount = refunds.reduce((sum, { amount }) => sum + amount, 0);
    if (set.refundedAmount === doc.total) Object.assign(set, { refundStatus: 'full', 'payment.status': 'refunded' });
  }
  await SalesOrder.collection.updateOne({ _id: doc._id }, { $set: set });
  return doc;
};

beforeAll(() => dbHandler.connect());
beforeEach(async () => {
  main = await makeBranch('Main', 'MAIN');
  second = await makeBranch('Second', 'SEC');
  admin = await createTestAdmin();
  seller = await createTestSalesperson(main._id);
  const category = await Category.create({ name: 'Oil', code: 'OIL' });
  [gasket, shoe] = await Product.create([
    { sku: 'P-1', name: 'Gasket', category: category._id, costPrice: 1, sellingPrice: 1 },
    { sku: 'P-2', name: 'Brake shoe', category: category._id, costPrice: 1, sellingPrice: 1 },
  ]);
});
afterEach(() => dbHandler.clearDatabase());
afterAll(() => dbHandler.closeDatabase());

describe('GET /api/reports/sales, worked by hand', () => {
  beforeEach(async () => {
    // Monday: 200 sold, cost 120. Both come back later, one to the shelf and one not.
    await order({
      lines: [[gasket, 2, 100, 60]], paid: 200, at: '2026-12-14T10:00',
      refunds: [
        { on: '2026-12-16T09:00', quantity: 1, amount: 100, disposition: 'sellable' },
        { on: '2026-12-17T09:00', quantity: 1, amount: 100, disposition: 'discarded' },
      ],
    });
    // Handed over Monday, paid Friday: Friday's sale.
    await order({ lines: [[gasket, 1, 100, 60]], paid: 100, at: '2026-12-14T11:00', paidAt: '2026-12-18T15:00', method: 'gcash' });
    // Tuesday: 300 less 20 discount, plus 12% VAT = 313.60. Cost 150.
    await order({ lines: [[shoe, 3, 100, 50]], paid: 400, discount: 20, tax: { rate: 12 }, at: '2026-12-15T10:00' });
    // A 0-peso sale nobody could pay: its 4 items still count.
    await order({ lines: [[shoe, 4, 0]], paid: 0, at: '2026-12-15T11:00' });
    // Either side of the week, in Manila time.
    await order({ branch: second, lines: [[shoe, 1, 70, 20]], paid: 70, at: '2026-12-20T23:59' });
    await order({ branch: second, lines: [[shoe, 1, 1000, 1]], paid: 1000, at: '2026-12-21T00:00' });
    await order({ branch: second, lines: [[shoe, 1, 1000, 1]], paid: 1000, at: '2026-12-13T23:59' });
    // Never part of sales.
    await order({ lines: [[gasket, 1, 50, 10]], paid: 20, at: '2026-12-16T10:00' });
    await order({ lines: [[gasket, 2, 30]], paid: 0, status: 'pending', at: '2026-12-16T10:00' });
    await order({ lines: [[gasket, 5, 10]], paid: 0, status: 'cancelled', at: '2026-12-16T10:00' });
  });

  it('adds up the week', async () => {
    const { totals } = await report(WEEK);
    expect(totals).toEqual({
      orders: 5, units: 9, sales: 683.6, refunds: 200, net: 483.6, vat: 33.6,
      // 120 + 60 + 150 + 20, less the 60 that went back on the shelf.
      cost: 290, profit: 160, unitsWithoutCost: 4, profitUnknown: 0,
    });
  });

  it('puts each sale on the day it was both completed and paid, and each refund on its own day', async () => {
    const { days } = await report(WEEK);
    expect(days.map(({ date, orders, units, net, profit }) => [date, orders, units, net, profit])).toEqual([
      ['2026-12-14', 1, 2, 200, 80],
      ['2026-12-15', 2, 7, 313.6, 130],
      ['2026-12-16', 0, -1, -100, -40],
      ['2026-12-17', 0, -1, -100, -100],
      ['2026-12-18', 1, 1, 100, 40],
      ['2026-12-19', 0, 0, 0, 0],
      ['2026-12-20', 1, 1, 70, 50],
    ]);
  });

  it('adds up to the same totals by branch, day, item, seller and payment method', async () => {
    const { totals, branches, days, products, staff, methods } = await report(WEEK);
    for (const rows of [branches, days, products, staff, methods]) {
      for (const field of ['units', 'net', 'cost', 'profit']) {
        expect(rows.reduce((sum, row) => sum + row[field], 0)).toBeCloseTo(totals[field], 2);
      }
    }
    expect(branches.map(({ name, net }) => [name, net])).toEqual([['Main', 413.6], ['Second', 70]]);
    expect(products.map(({ name, units }) => [name, units])).toEqual([['Brake shoe', 8], ['Gasket', 1]]);
    expect(methods.map(({ name, net }) => [name, net])).toEqual([['cash', 383.6], ['gcash', 100]]);
  });

  it('lists unpaid, open and cancelled orders apart from sales', async () => {
    const { unpaid, open, cancelled, orders } = await report(WEEK);
    expect(unpaid).toEqual({ orders: 1, units: 1, amount: 50, owed: 30 });
    expect(open).toEqual({ orders: 1, units: 2, amount: 60, owed: 60 });
    expect(cancelled).toEqual({ orders: 1, units: 5, amount: 50, owed: 0 });
    const kinds = (kind) => orders.filter((row) => row.kind === kind).length;
    expect(['sale', 'refund', 'unpaid', 'open', 'cancelled'].map(kinds)).toEqual([5, 2, 1, 1, 1]);
  });

  it('narrows to one branch, and shows a branch with nothing sold', async () => {
    const only = await report(`${WEEK}&branch=${second._id}`);
    expect(only.branches.map(({ name }) => name)).toEqual(['Second']);
    expect(only.totals.net).toBe(70);
    const quiet = await report('startDate=2026-12-19&endDate=2026-12-19');
    expect(quiet.branches.map(({ name, orders }) => [name, orders])).toEqual([['Main', 0], ['Second', 0]]);
  });

  it('agrees with the totals on the dashboard and sales page', async () => {
    const { totals } = await report(WEEK);
    const stats = (await send('get', `/sales/stats?${WEEK}`)).body.data;
    expect(stats.revenue.total).toBe(totals.net);
    expect(stats.refunds).toEqual({ orders: 1, amount: totals.refunds });
    const oneBranch = (await send('get', `/sales/stats?${WEEK}&branch=${second._id}`)).body.data;
    expect(oneBranch.revenue.total).toBe(70);
  });

  it('is for admins, and wants a sensible range', async () => {
    const mechanic = await createTestMechanic(main._id);
    expect((await send('get', `/reports/sales?${WEEK}`, undefined, seller)).status).toBe(403);
    expect((await send('get', `/reports/sales?${WEEK}`, undefined, mechanic)).status).toBe(403);
    for (const bad of ['', 'startDate=2026-12-14', 'startDate=2026-12-20&endDate=2026-12-14', 'startDate=2020-01-01&endDate=2026-01-01', 'startDate=2026-02-31&endDate=2026-03-01', `${WEEK}&branch=x`]) {
      expect((await send('get', `/reports/sales?${bad}`)).status).toBe(400);
    }
  });
});

describe('what a sale saves for the report', () => {
  let stock;
  const sell = (amountPaid, as = seller) =>
    send('post', '/sales', {
      branch: String(main._id), customer: { name: 'Ana' }, paymentMethod: 'cash', amountPaid,
      items: [{ product: String(gasket._id), quantity: 2 }, { product: String(shoe._id), quantity: 1 }],
    }, as);
  const costs = async (id) =>
    (await SalesOrder.findById(id).select('+items.unitCost').lean()).items.map((item) => item.unitCost);

  beforeEach(async () => {
    stock = await Stock.create({ product: gasket._id, branch: main._id, quantity: 20, costPrice: 60, sellingPrice: 100 });
    await Stock.create({ product: shoe._id, branch: main._id, quantity: 20, costPrice: 30, sellingPrice: 50 });
  });

  it('keeps the cost of the day, and never shows it in an order', async () => {
    const created = await sell(250);
    const { _id: id, items } = created.body.data;
    await Stock.updateOne({ _id: stock._id }, { costPrice: 99 });
    expect(await costs(id)).toEqual([60, 30]);

    const refund = await send('post', `/sales/${id}/refunds`, { items: [{ itemId: items[0]._id, quantity: 1, disposition: 'sellable' }] });
    expect(refund.status).toBe(201);
    const answers = [
      created, refund, await send('get', `/sales/${id}`), await send('get', '/sales'), await send('get', `/sales/${id}/invoice`),
      await send('get', `/sales/branch/${main._id}`), await send('put', `/sales/${id}/payment`, { paymentMethod: 'gcash' }),
    ];
    for (const { body } of answers) expect(JSON.stringify(body)).not.toContain('unitCost');
    expect(await costs(id)).toEqual([60, 30]);
  });

  it('keeps the costs when part of a delivered, unpaid order is voided', async () => {
    const { _id: id, items } = (await sell(0)).body.data;
    await send('put', `/sales/${id}/status`, { status: 'completed' });
    const voided = await send('post', `/sales/${id}/voids`, {
      reason: 'Returned', items: [{ itemId: items[0]._id, quantity: 1 }, { itemId: items[1]._id, quantity: 1 }],
    });
    expect(voided.status).toBe(201);
    expect(JSON.stringify(voided.body)).not.toContain('unitCost');
    expect(await costs(id)).toEqual([60]);
  });

  it('lets only an admin change the payment on a finished sale', async () => {
    const { _id: id } = (await sell(100)).body.data;
    expect((await send('put', `/sales/${id}/payment`, { amountPaid: 250 }, seller)).status).toBe(200);
    const refused = await send('put', `/sales/${id}/payment`, { amountPaid: 100 }, seller);
    expect(refused.status).toBe(403);
    expect(refused.body.message).toMatch(/admin/i);
    expect((await send('put', `/sales/${id}/payment`, { amountPaid: 100 })).status).toBe(200);
  });
});
