import { jest } from '@jest/globals';
import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin, createTestMechanic, createTestSalesperson } from './setup/testHelpers.js';
import ActivityLog from '../src/models/ActivityLog.js';
import Branch from '../src/models/Branch.js';
import Category from '../src/models/Category.js';
import Product from '../src/models/Product.js';
import Stock from '../src/models/Stock.js';
import User from '../src/models/User.js';
import activityRoutes from '../src/routes/activityRoutes.js';
import authRoutes from '../src/routes/authRoutes.js';
import branchRoutes from '../src/routes/branchRoutes.js';
import productRoutes from '../src/routes/productRoutes.js';
import salesRoutes from '../src/routes/salesRoutes.js';
import serviceRoutes from '../src/routes/serviceRoutes.js';
import stockRoutes from '../src/routes/stockRoutes.js';
import userRoutes from '../src/routes/userRoutes.js';

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/api/activity', activityRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/branches', branchRoutes);
app.use('/api/products', productRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/stock', stockRoutes);
app.use('/api/users', userRoutes);
app.use((err, req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message }));

let admin;
let seller;
let branch;
let category;
let product;
let stock;

const send = (method, path, body, as = admin) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${as.token}`).send(body);
const logs = (filter = {}) => ActivityLog.find(filter).sort({ createdAt: 1, _id: 1 }).lean();
const change = (log, field) => log.changes.find((entry) => entry.field === field);
const sell = (payment, as = seller) =>
  send('post', '/sales', {
    branch: String(branch._id),
    customer: { name: 'Ana' },
    items: [{ product: String(product._id), quantity: 2 }],
    ...payment,
  }, as);

beforeAll(async () => {
  await dbHandler.connect();
  await ActivityLog.init();
});
beforeEach(async () => {
  branch = await Branch.create({
    name: 'Main', code: 'MAIN',
    address: { street: '1 St', city: 'City', province: 'Province', postalCode: '1000', country: 'Philippines' },
    contact: { phone: '123-456-7890', email: 'm@branch.com' },
  });
  admin = await createTestAdmin();
  seller = await createTestSalesperson(branch._id);
  category = await Category.create({ name: 'Oil', code: 'OIL' });
  product = await Product.create({ sku: 'P-1', name: 'Gasket', category: category._id, costPrice: 50, sellingPrice: 90 });
  stock = await Stock.create({ product: product._id, branch: branch._id, quantity: 20, costPrice: 50, sellingPrice: 100 });
});
afterEach(() => dbHandler.clearDatabase());
afterAll(() => dbHandler.closeDatabase());

describe('activity log', () => {
  it('records nothing for writes no person asked for', async () => {
    expect(await logs()).toEqual([]);
  });

  it('records who made a sale, and each payment as its own entry', async () => {
    const order = (await sell({ paymentMethod: 'cash', amountPaid: 50 })).body.data;
    await send('put', `/sales/${order._id}/payment`, { amountPaid: 300, paymentMethod: 'cash' });

    const [created, payment, status] = await logs({ entityId: order._id });
    expect(created).toMatchObject({
      action: 'created', entity: 'SalesOrder', label: order.orderNumber,
      actor: { name: 'Sales Person', role: 'salesperson' },
      payment: { amount: 50, method: 'cash', paidBefore: 0, paidAfter: 50 },
    });
    expect(String(created.branch)).toBe(String(branch._id));
    // 300 handed over on a 200 order: 100 is change, so 150 more stayed.
    expect(payment).toMatchObject({
      action: 'payment', actor: { name: 'Admin User' },
      payment: { amount: 150, method: 'cash', paidBefore: 50, paidAfter: 200 },
    });
    expect(change(payment, 'Amount received')).toMatchObject({ from: '₱50.00', to: '₱300.00' });
    expect(status).toMatchObject({ action: 'status_changed' });
    expect(change(status, 'Status')).toMatchObject({ from: 'Pending', to: 'Completed' });
  });

  it('records a payment lowered or moved to another method', async () => {
    const order = (await sell({ paymentMethod: 'cash', amountPaid: 150 })).body.data;
    await send('put', `/sales/${order._id}/payment`, { amountPaid: 100 });
    await send('put', `/sales/${order._id}/payment`, { paymentMethod: 'gcash' });

    const [, lowered, moved] = await logs({ entityId: order._id });
    expect(lowered.payment).toMatchObject({ amount: -50, method: 'cash', paidBefore: 150, paidAfter: 100 });
    expect(moved.payment).toMatchObject({ amount: 0, method: 'gcash', methodBefore: 'cash' });
    expect(change(moved, 'Payment method')).toMatchObject({ from: 'Cash', to: 'GCash' });
  });

  it('records refunds and voids with their reason', async () => {
    const paid = (await sell({ paymentMethod: 'cash', amountPaid: 200 })).body.data;
    const refund = await send('post', `/sales/${paid._id}/refunds`, {
      items: [{ itemId: paid.items[0]._id, quantity: 1, disposition: 'sellable' }], reason: 'Wrong size',
    });
    expect(refund.status).toBeLessThan(300);
    const [refunded] = await logs({ entityId: paid._id, action: 'refund' });
    expect(refunded).toMatchObject({ note: 'Wrong size', payment: { amount: -100, method: 'cash' } });

    const open = (await sell({ paymentMethod: 'cash', amountPaid: 0 })).body.data;
    await send('post', `/sales/${open._id}/voids`, { reason: 'Changed mind' }, seller);
    const [voided] = await logs({ entityId: open._id, action: 'void' });
    expect(voided).toMatchObject({ note: 'Changed mind', actor: { name: 'Sales Person' } });
  });

  it('leaves no entry when the change was refused', async () => {
    const order = (await sell({ paymentMethod: 'cash', amountPaid: 50 })).body.data;
    await ActivityLog.collection.deleteMany({});
    // Refused after the order was already saved once inside the transaction.
    const refused = await send('post', `/sales/${order._id}/voids`, {
      items: [{ itemId: order.items[0]._id, quantity: 2 }], reason: 'No',
    });
    expect(refused.status).toBe(400);
    expect(await logs()).toEqual([]);
  });

  it('records branch prices, catalog prices and stock counts with old and new values', async () => {
    await send('patch', `/stock/${stock._id}/price`, { sellingPrice: 120 });
    await send('put', `/products/${product._id}`, { sellingPrice: 95 });
    await send('put', `/stock/${stock._id}/adjust`, { quantity: -3, reason: 'damaged' });

    const [branchPrice] = await logs({ entity: 'Stock' });
    expect(branchPrice).toMatchObject({ action: 'price_changed', label: 'Gasket' });
    expect(branchPrice.changes).toEqual([{ field: 'Selling price', from: '₱100.00', to: '₱120.00' }]);
    const [catalogPrice] = await logs({ entity: 'Product' });
    expect(catalogPrice.changes).toEqual([{ field: 'Selling price', from: '₱90.00', to: '₱95.00' }]);
    const [count] = await logs({ entity: 'StockMovement' });
    expect(count).toMatchObject({ action: 'stock_removed', label: 'Gasket' });
    expect(change(count, 'Quantity')).toMatchObject({ from: '20', to: '17' });
  });

  it('undoes a price change that could not be recorded', async () => {
    const create = jest.spyOn(ActivityLog, 'create').mockRejectedValue(new Error('log is down'));
    try {
      expect((await send('put', `/products/${product._id}`, { sellingPrice: 95 })).status).toBe(500);
      expect((await send('patch', `/stock/${stock._id}/price`, { sellingPrice: 120 })).status).toBe(500);
    } finally {
      create.mockRestore();
    }
    expect((await Product.findById(product._id)).sellingPrice).toBe(90);
    expect((await Stock.findById(stock._id)).sellingPrice).toBe(100);
  });

  it('records account changes by name and never the password', async () => {
    const target = await createTestMechanic(branch._id);
    await send('put', `/users/${target.user._id}`, { role: 'salesperson' });
    await send('patch', `/users/${target.user._id}/password`, { newPassword: 'brandnew99' });
    await send('patch', `/users/${target.user._id}/deactivate`);

    const all = await logs({ entity: 'User' });
    expect(all.map((log) => log.action)).toEqual(['updated', 'password_changed', 'archived']);
    expect(all[0].changes).toEqual([{ field: 'Role', from: 'Mechanic', to: 'Salesperson' }]);
    expect(JSON.stringify(all)).not.toMatch(/brandnew99|\$2[aby]\$/);
  });

  it('records branch settings and a mechanic by name', async () => {
    await send('patch', `/branches/${branch._id}/allow-negative-stock`, { enabled: true });
    const [setting] = await logs({ entity: 'Branch' });
    expect(setting.changes).toEqual([{ field: 'Sell without stock', from: 'No', to: 'Yes' }]);

    const mechanic = await createTestMechanic(branch._id);
    const job = (await send('post', '/services', {
      branch: String(branch._id), customer: { name: 'Ben', phone: '9171234567' },
      vehicle: { make: 'Honda', model: 'TMX' }, description: 'Leak',
    })).body.data;
    await send('put', `/services/${job._id}/assign`, { mechanicId: String(mechanic.user._id) });
    const assigned = (await logs({ entityId: job._id })).at(-1);
    expect(change(assigned, 'Mechanic')).toMatchObject({ to: 'Mechanic User' });
  });

  it('records staff sign-ins, failed ones and sign-outs, but not customers', async () => {
    const login = (email, password) => request(app).post('/api/auth/login').send({ email, password });
    await login('sales@example.com', 'wrong-password');
    const ok = await login('sales@example.com', 'password123');
    await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${ok.body.data.accessToken}`);
    await login('nobody@example.com', 'password123');
    await User.updateOne({ email: 'sales@example.com' }, { isActive: false });
    await login('sales@example.com', 'password123');
    await User.create({ name: 'C', email: 'c@example.com', password: 'password123', role: 'customer' });
    await login('c@example.com', 'password123');

    expect((await logs()).map((log) => [log.action, log.actor.name])).toEqual([
      ['login_failed', 'Sales Person'], ['login', 'Sales Person'], ['logout', 'Sales Person'],
      ['login_failed', 'Sales Person'],
    ]);
    expect((await logs()).at(-1).note).toMatch(/^Account is deactivated/);
  });

  it('cannot be edited or deleted', async () => {
    await send('patch', `/stock/${stock._id}/price`, { sellingPrice: 120 });
    const entry = await ActivityLog.findOne();
    await expect(ActivityLog.updateOne({ _id: entry._id }, { note: 'x' })).rejects.toThrow(/cannot be changed/);
    await expect(ActivityLog.deleteMany({})).rejects.toThrow(/cannot be changed/);
    await expect(ActivityLog.findByIdAndDelete(entry._id)).rejects.toThrow(/cannot be changed/);
    entry.note = 'x';
    await expect(entry.save()).rejects.toThrow(/cannot be changed/);
    await expect(entry.deleteOne()).rejects.toThrow(/cannot be changed/);
  });
});

describe('GET /api/activity', () => {
  beforeEach(async () => {
    await sell({ paymentMethod: 'cash', amountPaid: 50 });
    await send('patch', `/stock/${stock._id}/price`, { sellingPrice: 120 });
  });
  const list = async (query = '', as = admin) => request(app).get(`/api/activity${query}`).set('Authorization', `Bearer ${as.token}`);

  it('is for admins only', async () => {
    expect((await list('', seller)).status).toBe(403);
  });

  it('lists newest first and filters by person, action, branch, record and day', async () => {
    const all = await list();
    expect(all.body.data.map((log) => log.action)).toEqual(['price_changed', 'created']);
    expect(all.body.data[0].branch.name).toBe('Main');

    expect((await list(`?user=${seller.user._id}`)).body.data.map((log) => log.action)).toEqual(['created']);
    expect((await list('?action=price_changed')).body.data).toHaveLength(1);
    expect((await list('?money=true')).body.data.map((log) => log.action)).toEqual(['created']);
    expect((await list(`?branch=${branch._id}`)).body.data).toHaveLength(2);
    expect((await list(`?entity_id=${stock._id}`)).body.data).toHaveLength(1);
    expect((await list('?startDate=2020-01-01&endDate=2020-01-02')).body.data).toHaveLength(0);
    expect((await list('?action=nope')).status).toBe(400);
  });
});
