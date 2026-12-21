import request from 'supertest';
import express from 'express';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin, createTestSalesperson } from './setup/testHelpers.js';
import salesRoutes from '../src/routes/salesRoutes.js';
import branchRoutes from '../src/routes/branchRoutes.js';
import stockRoutes from '../src/routes/stockRoutes.js';
import SalesOrder from '../src/models/SalesOrder.js';
import Stock from '../src/models/Stock.js';
import Product from '../src/models/Product.js';
import Category from '../src/models/Category.js';
import Branch from '../src/models/Branch.js';

const app = express();
app.use(express.json());
app.use('/api/sales', salesRoutes);
app.use('/api/branches', branchRoutes);
app.use('/api/stock', stockRoutes);
app.use((err, req, res, _next) => {
  res.status(err.statusCode || 500).json({ success: false, message: err.message });
});

let admin;
let branch;
let product;

beforeAll(async () => {
  await dbHandler.connect();
});

beforeEach(async () => {
  admin = await createTestAdmin();
  branch = await Branch.create({
    name: 'Dry Run Branch',
    code: 'DRY',
    address: { street: '1 St', city: 'City', province: 'Province', postalCode: '1000', country: 'Philippines' },
    contact: { phone: '123-456-7890', email: 'dry@branch.com' },
    settings: { taxRate: 12 },
  });
  const category = await Category.create({ name: 'Parts', code: 'PARTS' });
  product = await Product.create({ name: 'Brake Shoe', category: category._id, costPrice: 60, sellingPrice: 100 });
});

afterEach(async () => {
  await dbHandler.clearDatabase();
});

afterAll(async () => {
  await dbHandler.closeDatabase();
});

const sell = (items, token = admin.token, amountPaid = 100000) =>
  request(app)
    .post('/api/sales')
    .set('Authorization', `Bearer ${token}`)
    .send({ branch: branch._id.toString(), customer: { name: 'Walk-in' }, items, taxRate: 0, paymentMethod: 'cash', amountPaid });

const allowNegative = (enabled, token = admin.token) =>
  request(app)
    .patch(`/api/branches/${branch._id}/allow-negative-stock`)
    .set('Authorization', `Bearer ${token}`)
    .send({ enabled });

const quantityOf = async () => (await Stock.findOne({ product: product._id, branch: branch._id }))?.quantity;

describe('selling without stock, per branch', () => {
  it('refuses a sale beyond stock while the branch setting is off', async () => {
    await Stock.create({ product: product._id, branch: branch._id, quantity: 0, costPrice: 60, sellingPrice: 100 });

    const res = await sell([{ product: product._id.toString(), quantity: 2 }]);

    expect(res.status).toBe(400);
    expect(await quantityOf()).toBe(0);
  });

  it('lets stock go negative once an admin enables it for the branch', async () => {
    await Stock.create({ product: product._id, branch: branch._id, quantity: 1, costPrice: 60, sellingPrice: 100 });
    expect((await allowNegative(true)).status).toBe(200);

    const res = await sell([{ product: product._id.toString(), quantity: 3 }]);

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('completed');
    expect(res.body.data.negativeStockAllowed).toBe(true);
    expect(await quantityOf()).toBe(-2);
  });

  it('sells a product the branch has never stocked, at the product price', async () => {
    await allowNegative(true);

    const res = await sell([
      { product: product._id.toString(), quantity: 2 },
      { product: product._id.toString(), quantity: 3 },
    ]);

    expect(res.status).toBe(201);
    expect(res.body.data.items[0].unitPrice).toBe(100);
    const rows = await Stock.find({ product: product._id, branch: branch._id });
    expect(rows).toHaveLength(1);
    expect(rows[0].quantity).toBe(-5);
    expect(rows[0].stockStatus).toBe('out-of-stock');
  });

  it('completes a pending order made while enabled even after the setting is turned off', async () => {
    await allowNegative(true);
    const created = await sell([{ product: product._id.toString(), quantity: 4 }], admin.token, 0);
    expect(created.body.data.status).toBe('pending');
    await allowNegative(false);

    const res = await request(app)
      .put(`/api/sales/${created.body.data._id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'completed' });

    expect(res.status).toBe(200);
    expect(await quantityOf()).toBe(-4);
  });

  it('changes only this setting, and only for an admin', async () => {
    const salesperson = await createTestSalesperson(branch._id);
    expect((await allowNegative(true, salesperson.token)).status).toBe(403);

    const res = await allowNegative(true);
    expect(res.status).toBe(200);
    const saved = await Branch.findById(branch._id);
    expect(saved.settings.allowNegativeStock).toBe(true);
    expect(saved.settings.taxRate).toBe(12);

    expect((await allowNegative('yes')).status).toBe(400);
  });

  it('still refuses a negative quantity written any other way', async () => {
    const stock = new Stock({ product: product._id, branch: branch._id, quantity: -1, costPrice: 1, sellingPrice: 2 });
    await expect(stock.save()).rejects.toThrow(/cannot be negative/i);
    expect(await SalesOrder.countDocuments()).toBe(0);
  });
});

describe('fixes found alongside', () => {
  it('deducts both lines when an order lists the same product twice', async () => {
    await Stock.create({ product: product._id, branch: branch._id, quantity: 10, costPrice: 60, sellingPrice: 100 });

    const res = await sell([
      { product: product._id.toString(), quantity: 2 },
      { product: product._id.toString(), quantity: 3 },
    ]);

    expect(res.status).toBe(201);
    expect(await quantityOf()).toBe(5);
  });

  it('moves a negative row by exactly the adjustment, and only upward', async () => {
    await allowNegative(true);
    await sell([{ product: product._id.toString(), quantity: 3 }]);
    expect(await quantityOf()).toBe(-3);

    const adjust = (adjustment) =>
      request(app)
        .post('/api/stock/adjust')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ product: product._id.toString(), branch: branch._id.toString(), adjustment, reason: 'inventory_count' });

    expect((await adjust(1)).status).toBe(200);
    expect(await quantityOf()).toBe(-2);
    const down = await adjust(-1);
    expect(down.status).toBe(400);
    expect(down.body.message).toMatch(/already below zero/);
    expect(await quantityOf()).toBe(-2);
  });
});
