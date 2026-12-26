import request from 'supertest';
import express from 'express';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin, createTestSalesperson } from './setup/testHelpers.js';
import salesRoutes from '../src/routes/salesRoutes.js';
import ActivityLog from '../src/models/ActivityLog.js';
import Branch from '../src/models/Branch.js';
import Category from '../src/models/Category.js';
import Product from '../src/models/Product.js';
import SalesOrder from '../src/models/SalesOrder.js';
import Stock from '../src/models/Stock.js';
import Transaction from '../src/models/Transaction.js';

const app = express();
app.use(express.json());
app.use('/api/sales', salesRoutes);
app.use((err, req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message }));

let admin;
let seller;
let stock;
let order;

const send = (method, path, as, body) =>
  request(app)[method](`/api/sales${path}`).set('Authorization', `Bearer ${as.token}`).send(body);
const ask = (quantity = 1, reason = 'Wrong size', as = seller) =>
  send('post', `/${order._id}/refunds`, as, { items: [{ itemId: order.items[0]._id, quantity, disposition: 'sellable' }], reason });
const review = (requestId, body, as = admin) => send('post', `/${order._id}/refund-requests/${requestId}/review`, as, body);
const inStock = async () => (await Stock.findById(stock._id)).quantity;
const refundsBooked = () => Transaction.countDocuments({ type: 'refund' });

beforeAll(async () => {
  await dbHandler.connect();
  await ActivityLog.init();
});
beforeEach(async () => {
  const branch = await Branch.create({
    name: 'Main', code: 'MAIN',
    address: { street: '1 St', city: 'City', province: 'Province', postalCode: '1000', country: 'Philippines' },
    contact: { phone: '123-456-7890', email: 'm@branch.com' },
  });
  admin = await createTestAdmin();
  seller = await createTestSalesperson(branch._id);
  const category = await Category.create({ name: 'Oil', code: 'OIL' });
  const product = await Product.create({ sku: 'P-1', name: 'Gasket', category: category._id, costPrice: 50, sellingPrice: 100 });
  stock = await Stock.create({ product: product._id, branch: branch._id, quantity: 10, costPrice: 50, sellingPrice: 100 });
  const sale = await send('post', '/', seller, {
    branch: String(branch._id), customer: { name: 'Ana' },
    items: [{ product: String(product._id), quantity: 3 }], paymentMethod: 'cash', amountPaid: 300,
  });
  order = sale.body.data;
});
afterEach(() => dbHandler.clearDatabase());
afterAll(() => dbHandler.closeDatabase());

describe('refund approval', () => {
  it("turns a salesperson's refund into a request that moves no money or stock", async () => {
    const res = await ask(2);
    expect(res.status).toBe(202);
    expect(res.body.data.order).toMatchObject({ refunds: [], refundStatus: 'none', refundedAmount: 0 });
    expect(res.body.data.order.refundRequests).toMatchObject([
      { status: 'pending', amount: 200, reason: 'Wrong size', requestedBy: { name: 'Sales Person' } },
    ]);
    expect(await inStock()).toBe(7);
    expect(await refundsBooked()).toBe(0);
  });

  it('records the refund once an admin approves, and refuses a second decision', async () => {
    const { request: asked } = (await ask(2)).body.data;
    const res = await review(asked._id, { decision: 'approved' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      refundedAmount: 200, refundStatus: 'partial',
      refunds: [{ amount: 200, reason: 'Wrong size', processedBy: { name: 'Admin User' } }],
      refundRequests: [{ status: 'approved', reviewedBy: { name: 'Admin User' } }],
    });
    expect(await inStock()).toBe(9);
    expect(await refundsBooked()).toBe(1);

    expect((await review(asked._id, { decision: 'approved' })).status).toBe(400);
    expect((await review(asked._id, { decision: 'rejected', note: 'Late' })).status).toBe(400);
    expect(await refundsBooked()).toBe(1);
  });

  it('refunds once when two admins approve at the same moment', async () => {
    const { request: asked } = (await ask(1)).body.data;
    const results = await Promise.all([1, 2].map(() => review(asked._id, { decision: 'approved' })));
    expect(results.map((r) => r.status).sort()[0]).toBe(200);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await refundsBooked()).toBe(1);
    expect(await inStock()).toBe(8);
  });

  it('rejects with a reason, changes nothing, and lets the salesperson ask again', async () => {
    const { request: asked } = (await ask()).body.data;
    expect((await review(asked._id, { decision: 'rejected' })).status).toBe(400);
    const res = await review(asked._id, { decision: 'rejected', note: 'Used already' });
    expect(res.body.data.refundRequests).toMatchObject([{ status: 'rejected', reviewNote: 'Used already' }]);
    expect(await inStock()).toBe(7);
    expect(await refundsBooked()).toBe(0);
    expect((await ask()).status).toBe(202);
  });

  it('refuses a salesperson who approves, asks twice, gives no reason or asks for too much', async () => {
    expect((await ask(4)).status).toBe(400);
    expect((await ask(1, '  ')).status).toBe(400);
    const { request: asked } = (await ask()).body.data;
    expect((await ask()).status).toBe(400);
    expect((await review(asked._id, { decision: 'approved' }, seller)).status).toBe(403);
    expect((await SalesOrder.findById(order._id)).refundRequests).toHaveLength(1);
    expect(await refundsBooked()).toBe(0);
  });

  it('will not approve units an admin has refunded since', async () => {
    const { request: asked } = (await ask(2)).body.data;
    expect((await ask(2, 'Defect', admin)).status).toBe(201);
    const res = await review(asked._id, { decision: 'approved' });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('Only 1 of Gasket');
    expect((await SalesOrder.findById(order._id)).refundRequests[0].status).toBe('pending');
    expect(await refundsBooked()).toBe(1);
  });

  it('answers an unknown request with 404', async () => {
    expect((await review(order._id, { decision: 'approved' })).status).toBe(404);
  });

  it('lists the orders waiting for a decision', async () => {
    const waiting = async (as = admin) => (await send('get', '/?refundRequest=pending', as)).body.data.map((o) => o._id);
    expect(await waiting()).toEqual([]);
    const { request: asked } = (await ask()).body.data;
    expect(await waiting()).toEqual([order._id]);
    expect(await waiting(seller)).toEqual([order._id]);
    await review(asked._id, { decision: 'approved' });
    expect(await waiting()).toEqual([]);
  });

  it('audits who asked, who decided and why', async () => {
    const first = (await ask()).body.data.request;
    await review(first._id, { decision: 'rejected', note: 'Used already' });
    const second = (await ask(1, 'Defect')).body.data.request;
    await review(second._id, { decision: 'approved' });

    const logs = await ActivityLog.find({ entityId: order._id, action: /refund/ }).sort({ createdAt: 1, _id: 1 }).lean();
    expect(logs.map((log) => [log.action, log.actor.name, log.note])).toEqual([
      ['refund_requested', 'Sales Person', 'Wrong size'],
      ['refund_rejected', 'Admin User', 'Used already'],
      ['refund_requested', 'Sales Person', 'Defect'],
      ['refund', 'Admin User', 'Defect'],
    ]);
    expect(logs[0].changes).toMatchObject([{ field: 'Refund request', from: '', to: 'Waiting for approval: Gasket x1, ₱100.00' }]);
    expect(logs[0].payment).toBeUndefined();
    expect(logs[3].payment).toMatchObject({ amount: -100, method: 'cash' });
  });
});
