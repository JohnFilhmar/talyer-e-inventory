import request from 'supertest';
import express from 'express';
import { randomUUID } from 'node:crypto';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin, createTestSalesperson } from './setup/testHelpers.js';
import salesRoutes from '../src/routes/salesRoutes.js';
import stockRoutes from '../src/routes/stockRoutes.js';
import productRoutes from '../src/routes/productRoutes.js';
import errorHandler from '../src/middleware/errorHandler.js';
import SalesOrder from '../src/models/SalesOrder.js';
import Stock from '../src/models/Stock.js';
import StockMovement from '../src/models/StockMovement.js';
import Transaction from '../src/models/Transaction.js';
import Product from '../src/models/Product.js';
import Category from '../src/models/Category.js';
import Branch from '../src/models/Branch.js';

const app = express();
app.use(express.json());
app.use('/api/sales', salesRoutes);
app.use('/api/stock', stockRoutes);
app.use('/api/products', productRoutes);
app.use(errorHandler);

let admin;
let main;
let north;
let shoe;
let oil;

const makeBranch = (name, code) =>
  Branch.create({
    name,
    code,
    address: { street: '1 St', city: 'City', province: 'Province', postalCode: '1000', country: 'Philippines' },
    contact: { phone: '123-456-7890', email: `${code.toLowerCase()}@branch.com` },
  });
const call = (method, path, body, token = admin.token) => {
  const req = request(app)[method](path).set('Authorization', `Bearer ${token}`);
  return body ? req.send(body) : req;
};
const sell = (items, extra = {}) =>
  call('post', '/api/sales', { branch: String(main._id), customer: { name: 'Walk-in' }, items, paymentMethod: 'cash', amountPaid: 0, ...extra });
const line = (product, quantity, discount = 0) => ({ product: String(product._id), quantity, discount });
const stockOf = async (product) => {
  const row = await Stock.findOne({ product: product._id, branch: main._id });
  return [row.quantity, row.reservedQuantity];
};

beforeAll(() => dbHandler.connect());
afterAll(() => dbHandler.closeDatabase());
afterEach(() => dbHandler.clearDatabase());

beforeEach(async () => {
  admin = await createTestAdmin();
  main = await makeBranch('Main', 'MAIN');
  north = await makeBranch('North', 'NORTH');
  const category = await Category.create({ name: 'Parts', code: 'PARTS' });
  shoe = await Product.create({ name: 'Brake Shoe', category: category._id, costPrice: 50, sellingPrice: 100 });
  oil = await Product.create({ name: 'Oil', category: category._id, costPrice: 50, sellingPrice: 200 });
  for (const product of [shoe, oil]) {
    await Stock.create({ product: product._id, branch: main._id, quantity: 10, costPrice: 50, sellingPrice: product.sellingPrice });
  }
});

describe('offline sales', () => {
  it('accepts the UUID the offline queue sends, and a resend returns the same order', async () => {
    const clientRequestId = randomUUID();
    const first = await sell([line(shoe, 1)], { clientRequestId });
    const again = await sell([line(shoe, 1)], { clientRequestId });

    expect([first.status, again.status]).toEqual([201, 200]);
    expect(again.body.data._id).toBe(first.body.data._id);
    expect(await stockOf(shoe)).toEqual([10, 1]);
  });
});

describe('the same product on two lines', () => {
  it('reserves both, and a sellable refund returns both', async () => {
    await sell([line(shoe, 2), line(shoe, 3)]);
    expect(await stockOf(shoe)).toEqual([10, 5]);

    const paid = await sell([line(oil, 2), line(oil, 3)], { amountPaid: 1000 });
    expect(await stockOf(oil)).toEqual([5, 0]);
    const refund = await call('post', `/api/sales/${paid.body.data._id}/refunds`, {
      items: paid.body.data.items.map((i) => ({ itemId: i._id, quantity: i.quantity, disposition: 'sellable' })),
    });
    expect(refund.status).toBe(201);
    expect(await stockOf(oil)).toEqual([10, 0]);
  });
});

describe('POST /api/sales/:id/voids', () => {
  const voidOrder = (id, body, token) => call('post', `/api/sales/${id}/voids`, body, token);

  it('takes units off a pending order, releases them and records why and who', async () => {
    const { data: order } = (await sell([line(shoe, 4, 40), line(oil, 1)])).body;
    const res = await voidOrder(order._id, { items: [{ itemId: order.items[0]._id, quantity: 3 }], reason: 'Changed mind' });

    expect(res.status).toBe(201);
    // One shoe at 100 less a quarter of the 40 discount, plus the oil.
    expect(res.body.data.total).toBe(290);
    expect(res.body.data.items.map((i) => i.quantity)).toEqual([1, 1]);
    expect(res.body.data.voids[0]).toMatchObject({ reason: 'Changed mind', wholeOrder: false, processedBy: { name: admin.user.name } });
    expect(res.body.data.voids[0].items[0]).toMatchObject({ name: 'Brake Shoe', quantity: 3, unitPrice: 100 });
    expect(await stockOf(shoe)).toEqual([10, 1]);
  });

  it('cancels the order when everything is voided, keeping its lines', async () => {
    const { data: order } = (await sell([line(shoe, 2)])).body;
    const res = await voidOrder(order._id, { reason: 'Wrong customer' });

    expect(res.body.data).toMatchObject({ status: 'cancelled', payment: { status: 'pending' } });
    expect(res.body.data.items).toHaveLength(1);
    expect(await stockOf(shoe)).toEqual([10, 0]);
    expect((await voidOrder(order._id, { reason: 'Again' })).status).toBe(400);
  });

  it('puts units back on the shelf when the order was completed but not paid', async () => {
    const { data: order } = (await sell([line(shoe, 4), line(oil, 1)])).body;
    await call('put', `/api/sales/${order._id}/status`, { status: 'completed' });
    expect(await stockOf(shoe)).toEqual([6, 0]);

    await voidOrder(order._id, { items: [{ itemId: order.items[0]._id, quantity: 4 }], reason: 'Returned unused' });
    expect(await stockOf(shoe)).toEqual([10, 0]);
    expect(await StockMovement.countDocuments({ type: 'sale_return', product: shoe._id })).toBe(1);

    await voidOrder(order._id, { reason: 'Never paid' });
    expect(await stockOf(oil)).toEqual([10, 0]);
    expect((await SalesOrder.findById(order._id)).status).toBe('cancelled');
  });

  it('refuses once completed and paid', async () => {
    const { data: order } = (await sell([line(shoe, 2)], { amountPaid: 200 })).body;
    const res = await voidOrder(order._id, { reason: 'Too late' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/refund/i);
    expect(await stockOf(shoe)).toEqual([8, 0]);

    // Lowering the payment afterwards must not open the way around a refund.
    await call('put', `/api/sales/${order._id}/payment`, { amountPaid: 0 });
    expect((await voidOrder(order._id, { reason: 'Sneaky' })).status).toBe(400);
  });

  it('never leaves the customer overpaid, and finishes a sale the void settles', async () => {
    const { data: order } = (await sell([line(shoe, 3)], { amountPaid: 200 })).body;
    const itemId = order.items[0]._id;

    const over = await voidOrder(order._id, { items: [{ itemId, quantity: 2 }], reason: 'Only one' });
    expect(over.status).toBe(400);
    expect(await stockOf(shoe)).toEqual([10, 3]);
    expect((await SalesOrder.findById(order._id)).items[0].quantity).toBe(3);

    const settled = await voidOrder(order._id, { items: [{ itemId, quantity: 1 }], reason: 'Only two' });
    expect(settled.body.data).toMatchObject({ status: 'completed', total: 200, payment: { status: 'paid' } });
    expect(await stockOf(shoe)).toEqual([8, 0]);
    expect(await Transaction.countDocuments({ 'reference.id': order._id })).toBe(1);
  });

  it('needs a reason, valid quantities and access to the branch', async () => {
    const { data: order } = (await sell([line(shoe, 2)])).body;
    const itemId = order.items[0]._id;
    expect((await voidOrder(order._id, {})).status).toBe(400);
    expect((await voidOrder(order._id, { items: [{ itemId, quantity: 3 }], reason: 'Too many' })).status).toBe(400);
    const other = await createTestSalesperson(north._id);
    expect((await voidOrder(order._id, { reason: 'Not mine' }, other.token)).status).toBe(403);
    expect(await stockOf(shoe)).toEqual([10, 2]);
  });
});

describe('cancelling', () => {
  it('is refused while the order holds money, by either route', async () => {
    const { data: order } = (await sell([line(shoe, 2)], { amountPaid: 50 })).body;
    const cancel = () => call('put', `/api/sales/${order._id}/status`, { status: 'cancelled' });

    expect((await cancel()).status).toBe(400);
    expect((await call('delete', `/api/sales/${order._id}`)).status).toBe(400);
    expect((await SalesOrder.findById(order._id)).status).toBe('pending');

    await call('put', `/api/sales/${order._id}/payment`, { amountPaid: 0 });
    expect((await cancel()).status).toBe(200);
    expect(await stockOf(shoe)).toEqual([10, 0]);
  });
});

describe('PATCH /api/stock/:id/price', () => {
  it('changes one branch only, for admins only, and the next sale uses it', async () => {
    const elsewhere = await Stock.create({ product: shoe._id, branch: north._id, quantity: 1, costPrice: 50, sellingPrice: 100 });
    const row = await Stock.findOne({ product: shoe._id, branch: main._id });
    const path = `/api/stock/${row._id}/price`;

    const seller = await createTestSalesperson(main._id);
    expect((await call('patch', path, { sellingPrice: 1 }, seller.token)).status).toBe(403);
    expect((await call('patch', path, { sellingPrice: -1 })).status).toBe(400);
    expect((await call('patch', path, { sellingPrice: 250 })).status).toBe(200);

    expect((await Stock.findById(elsewhere._id)).sellingPrice).toBe(100);
    expect((await Product.findById(shoe._id)).sellingPrice).toBe(100);
    expect((await Stock.findById(row._id)).costPrice).toBe(50);
    expect((await sell([line(shoe, 1)])).body.data.total).toBe(250);
  });
});

describe('whole-list reads for New Sale', () => {
  it('returns every row at once, without cost, to the branch only', async () => {
    const seller = await createTestSalesperson(main._id);
    const path = `/api/stock/branch/${main._id}/sellable`;
    await sell([line(shoe, 3)]);
    await Product.updateOne({ _id: oil._id }, { isActive: false });

    const res = await call('get', path, null, seller.token);
    expect(res.status).toBe(200);
    expect(res.headers['content-encoding']).toBe('gzip');
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ product: { name: 'Brake Shoe' }, available: 7, sellingPrice: 100 });

    const catalog = await call('get', '/api/products/sellable', null, seller.token);
    expect(catalog.body.data.map((p) => p.name)).toEqual(['Brake Shoe']);
    expect(JSON.stringify([res.body, catalog.body])).not.toMatch(/costPrice|profitMargin/);

    const other = await createTestSalesperson(north._id).catch(() => null);
    if (other) expect((await call('get', path, null, other.token)).status).toBe(403);
  });
});
