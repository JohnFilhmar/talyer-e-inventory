import request from 'supertest';
import express from 'express';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin, createTestSalesperson } from './setup/testHelpers.js';
import salesRoutes from '../src/routes/salesRoutes.js';
import SalesOrder from '../src/models/SalesOrder.js';
import Product from '../src/models/Product.js';
import Category from '../src/models/Category.js';
import Branch from '../src/models/Branch.js';
import { createdAtRange } from '../src/utils/reportingPeriod.js';

const app = express();
app.use(express.json());
app.use('/api/sales', salesRoutes);

let admin;
let main;
let north;

const makeBranch = (name, code) =>
  Branch.create({
    name,
    code,
    address: { street: '1 St', city: 'City', province: 'Province', postalCode: '1000', country: 'Philippines' },
    contact: { phone: '123-456-7890', email: `${code.toLowerCase()}@branch.com` },
  });

const makeOrder = (branch, product, customer, createdAt) =>
  SalesOrder.create({
    branch: branch._id,
    customer,
    items: [{ product: product._id, sku: product.sku, name: product.name, quantity: 1, unitPrice: 100, total: 100 }],
    subtotal: 100,
    total: 100,
    payment: { method: 'cash', amountPaid: 0 },
    processedBy: admin.user._id,
    ...(createdAt && { createdAt }),
  });

const list = (params, token = admin.token) =>
  request(app).get('/api/sales').query(params).set('Authorization', `Bearer ${token}`);
const customers = (res) => res.body.data.map((order) => order.customer.name).sort();

beforeAll(() => dbHandler.connect());
afterAll(() => dbHandler.closeDatabase());
afterEach(() => dbHandler.clearDatabase());

beforeEach(async () => {
  admin = await createTestAdmin();
  main = await makeBranch('Main', 'MAIN');
  north = await makeBranch('North', 'NORTH');
  const category = await Category.create({ name: 'Parts', code: 'PARTS' });
  const add = (name, sku, barcode) =>
    Product.create({ name, sku, barcode, category: category._id, costPrice: 50, sellingPrice: 100 });
  const shoe = await add('SLV Brake Shoe TMX', 'PROD-000501', '4806506820984');
  const oil = await add('Caltex Havoline 10W-40', 'PROD-000502', 'HAV`40 1L');

  // 23:30 on 20 December and 07:00 on 21 December, Manila time.
  await makeOrder(main, shoe, { name: 'Juan Cruz', phone: '09171234567' }, new Date('2026-12-20T15:30:00Z'));
  await makeOrder(north, oil, { name: 'Ana Reyes' }, new Date('2026-12-20T23:00:00Z'));
});

describe('GET /api/sales search', () => {
  it('finds orders by a product on them: name words, SKU or scanned barcode', async () => {
    expect(customers(await list({ search: 'brake slv' }))).toEqual(['Juan Cruz']);
    expect(customers(await list({ search: 'PROD-000502' }))).toEqual(['Ana Reyes']);
    expect(customers(await list({ search: '4806506820984' }))).toEqual(['Juan Cruz']);
    expect(customers(await list({ search: 'HAV`40 1L' }))).toEqual(['Ana Reyes']);
  });

  it('still finds by order number, customer and phone, and mixes them with a product', async () => {
    const { orderNumber } = await SalesOrder.findOne({ 'customer.name': 'Juan Cruz' });
    expect(customers(await list({ search: orderNumber }))).toEqual(['Juan Cruz']);
    expect(customers(await list({ search: '0917 123 4567' }))).toEqual(['Juan Cruz']);
    expect(customers(await list({ search: 'juan brake' }))).toEqual(['Juan Cruz']);
    expect(customers(await list({ search: 'ana brake' }))).toEqual([]);
  });

  it('never shows a salesperson another branch, whatever they search for', async () => {
    const seller = await createTestSalesperson(main._id);
    expect(customers(await list({ search: 'havoline' }, seller.token))).toEqual([]);
    expect(customers(await list({ search: 'HAV`40 1L' }, seller.token))).toEqual([]);
  });

  it('sorts by customer, a column the list offers', async () => {
    const res = await list({ sortBy: 'customer.name', sortOrder: 'asc' });
    expect(res.status).toBe(200);
    expect(res.body.data.map((order) => order.customer.name)).toEqual(['Ana Reyes', 'Juan Cruz']);
  });
});

describe('GET /api/sales date range', () => {
  it('reads plain dates as whole Manila days, the last one included', async () => {
    expect(customers(await list({ startDate: '2026-12-20', endDate: '2026-12-20' }))).toEqual(['Juan Cruz']);
    expect(customers(await list({ startDate: '2026-12-21', endDate: '2026-12-21' }))).toEqual(['Ana Reyes']);
    expect(customers(await list({ startDate: '2026-12-20', endDate: '2026-12-21' }))).toEqual(['Ana Reyes', 'Juan Cruz']);
  });

  it('keeps a full timestamp exactly as sent', () => {
    expect(createdAtRange('2026-12-20T01:00:00Z', '2026-12-20T02:00:00Z', 'Asia/Manila')).toEqual({
      $gte: new Date('2026-12-20T01:00:00Z'),
      $lte: new Date('2026-12-20T02:00:00Z'),
    });
    expect(createdAtRange(undefined, undefined, 'Asia/Manila')).toBeNull();
  });
});
