import request from 'supertest';
import express from 'express';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin, createTestSalesperson } from './setup/testHelpers.js';
import productRoutes from '../src/routes/productRoutes.js';
import stockRoutes from '../src/routes/stockRoutes.js';
import Product from '../src/models/Product.js';
import Category from '../src/models/Category.js';
import Branch from '../src/models/Branch.js';
import Stock from '../src/models/Stock.js';
import { stripCost } from '../src/middleware/hideCost.js';

const app = express();
app.use(express.json());
app.use('/api/products', productRoutes);
app.use('/api/stock', stockRoutes);

const COST = /"(costPrice|profitMargin)"/;

let branch;
let cheap;
let dear;

beforeAll(async () => {
  await dbHandler.connect();
});

beforeEach(async () => {
  branch = await Branch.create({
    name: 'Main Branch',
    code: 'MAIN',
    address: { street: '1 St', city: 'City', province: 'Province', postalCode: '1000', country: 'Philippines' },
    contact: { phone: '123-456-7890', email: 'main@branch.com' },
  });
  const category = await Category.create({ name: 'Lubricants', code: 'LUBRICANTS' });
  // Named so that name order and cost order disagree.
  cheap = await Product.create({ name: 'Zeta Oil', category: category._id, costPrice: 100, sellingPrice: 300 });
  dear = await Product.create({ name: 'Alpha Oil', category: category._id, costPrice: 250, sellingPrice: 300 });
  await Stock.create({ product: cheap._id, branch: branch._id, quantity: 4, costPrice: 100, sellingPrice: 300 });
});

afterEach(async () => {
  await dbHandler.clearDatabase();
});

afterAll(async () => {
  await dbHandler.closeDatabase();
});

const get = (token, path) => request(app).get(path).set('Authorization', `Bearer ${token}`);

describe('stripCost', () => {
  it('removes cost keys at any depth and keeps everything else', () => {
    expect(stripCost({ a: 1, costPrice: 2, items: [{ profitMargin: 3, product: { costPrice: 4, name: 'x' } }] }))
      .toEqual({ a: 1, items: [{ product: { name: 'x' } }] });
    expect(stripCost(null)).toBeNull();
  });
});

describe('cost is hidden from everyone but admins', () => {
  it.each([
    ['product list', () => '/api/products'],
    ['product detail', () => `/api/products/${cheap._id}`],
    ['product stock', () => `/api/stock/product/${cheap._id}`],
    ['stock list', () => '/api/stock'],
    ['branch stock', () => `/api/stock/branch/${branch._id}`],
  ])('%s sends no cost or margin to a salesperson', async (_label, path) => {
    const { token } = await createTestSalesperson(branch._id);
    const res = await get(token, path());

    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(COST);
  });

  it('still sends cost and margin to an admin', async () => {
    const { token } = await createTestAdmin();
    const detail = await get(token, `/api/products/${cheap._id}`);
    const stock = await get(token, `/api/stock/product/${cheap._id}`);

    expect(detail.body.data).toMatchObject({ costPrice: 100, profitMargin: 200 });
    expect(stock.body.data.branches[0].costPrice).toBe(100);
  });

  it('ignores a salesperson\'s sort by cost, so cost order cannot be inferred', async () => {
    const salesperson = await createTestSalesperson(branch._id);
    const admin = await createTestAdmin();
    const path = '/api/products?sortBy=costPrice&sortOrder=desc';

    // Admin: by cost, highest first. Salesperson: the default (name) order in the
    // requested direction, which here is the reverse of the cost order.
    expect((await get(admin.token, path)).body.data.map((p) => p.name)).toEqual(['Alpha Oil', 'Zeta Oil']);
    expect((await get(salesperson.token, path)).body.data.map((p) => p.name)).toEqual(['Zeta Oil', 'Alpha Oil']);
  });
});

describe('restock cost is admin-only to set', () => {
  const restock = (token, body) =>
    request(app).post('/api/stock/restock').set('Authorization', `Bearer ${token}`).send(body);

  it('refuses a cost price from a salesperson and changes nothing', async () => {
    const { token } = await createTestSalesperson(branch._id);
    const res = await restock(token, { product: String(dear._id), branch: String(branch._id), quantity: 5, costPrice: 1 });

    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Only admins can set a cost price');
    expect(await Stock.countDocuments({ product: dear._id })).toBe(0);
  });

  it('lets a salesperson restock without one, the new row taking the product cost', async () => {
    const { token } = await createTestSalesperson(branch._id);
    const res = await restock(token, { product: String(dear._id), branch: String(branch._id), quantity: 5, sellingPrice: 300 });

    expect(res.status).toBe(201);
    expect(JSON.stringify(res.body)).not.toMatch(COST);
    expect((await Stock.findOne({ product: dear._id }).lean()).costPrice).toBe(250);
  });

  it('still lets an admin set the cost', async () => {
    const { token } = await createTestAdmin();
    const res = await restock(token, { product: String(cheap._id), branch: String(branch._id), quantity: 1, costPrice: 120 });

    expect(res.status).toBe(201);
    expect((await Stock.findOne({ product: cheap._id }).lean()).costPrice).toBe(120);
  });
});
