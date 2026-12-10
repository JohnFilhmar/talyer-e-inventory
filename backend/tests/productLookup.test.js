import request from 'supertest';
import express from 'express';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin, createTestSalesperson, createTestUser } from './setup/testHelpers.js';
import productRoutes from '../src/routes/productRoutes.js';
import Product from '../src/models/Product.js';
import Category from '../src/models/Category.js';
import Branch from '../src/models/Branch.js';
import Stock from '../src/models/Stock.js';

const app = express();
app.use(express.json());
app.use('/api/products', productRoutes);

const makeBranch = (name, code) =>
  Branch.create({
    name,
    code,
    address: { street: '1 St', city: 'City', province: 'Province', postalCode: '1000', country: 'Philippines' },
    contact: { phone: '123-456-7890', email: `${code.toLowerCase()}@branch.com` },
  });

let main;
let second;
let product;

beforeAll(async () => {
  await dbHandler.connect();
});

beforeEach(async () => {
  main = await makeBranch('Main Branch', 'MAIN');
  second = await makeBranch('Second Branch', 'SECOND');
  const category = await Category.create({ name: 'Lubricants', code: 'LUBRICANTS', color: '#EAB308' });
  product = await Product.create({
    name: 'SLICK 4T 10W-40 800ML', sku: 'PROD-000900', barcode: 'SLK40', brand: 'Slick',
    category: category._id, costPrice: 200, sellingPrice: 280,
    specifications: { volume: 800, volumeUnit: 'ml', viscosity: '10W-40' },
  });
  await Stock.create({ product: product._id, branch: main._id, quantity: 7, reservedQuantity: 2, costPrice: 200, sellingPrice: 280 });
  await Stock.create({ product: product._id, branch: second._id, quantity: 3, costPrice: 210, sellingPrice: 300 });
});

afterEach(async () => {
  await dbHandler.clearDatabase();
});

afterAll(async () => {
  await dbHandler.closeDatabase();
});

const lookup = (token, code) =>
  request(app).get(`/api/products/lookup?code=${encodeURIComponent(code)}`).set('Authorization', `Bearer ${token}`);

describe('GET /api/products/lookup', () => {
  it('gives an admin cost, margin and every branch', async () => {
    const { token } = await createTestAdmin();
    const res = await lookup(token, 'SLK40');

    expect(res.status).toBe(200);
    expect(res.body.data.matchedBy).toBe('barcode');
    expect(res.body.data.product).toMatchObject({ sku: 'PROD-000900', sellingPrice: 280, costPrice: 200, profitMargin: 40 });
    expect(res.body.data.product.specifications).toMatchObject({ volume: 800, volumeUnit: 'ml' });
    expect(res.body.data.stock.scope).toBe('all');
    expect(res.body.data.stock.branches.map((b) => [b.branchName, b.availableQuantity, b.costPrice]))
      .toEqual([['Main Branch', 5, 200], ['Second Branch', 3, 210]]);
    expect(res.body.data.stock.totalAvailable).toBe(8);
  });

  it('gives a salesperson the selling price and their own branch only, with no cost anywhere', async () => {
    const { token } = await createTestSalesperson(main._id);
    const res = await lookup(token, 'SLK40');

    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/costPrice|profitMargin/);
    expect(res.body.data.product.sellingPrice).toBe(280);
    expect(res.body.data.stock).toMatchObject({ scope: 'branch', totalAvailable: 5 });
    expect(res.body.data.stock.branches.map((b) => b.branchName)).toEqual(['Main Branch']);
  });

  it('falls back to the SKU, ignoring case', async () => {
    const { token } = await createTestAdmin();
    const res = await lookup(token, 'prod-000900');

    expect(res.status).toBe(200);
    expect(res.body.data.matchedBy).toBe('sku');
  });

  it('finds a long barcode with spaces and symbols exactly as stored', async () => {
    const { token } = await createTestAdmin();
    const code = `SLK 40\`#&+${'7'.repeat(110)}`;
    await Product.updateOne({ _id: product._id }, { barcode: code });

    const res = await lookup(token, code);
    expect(res.status).toBe(200);
    expect(res.body.data.product.barcode).toBe(code);
  });

  it('says so when only an archived product has the code', async () => {
    const { token } = await createTestAdmin();
    await Product.updateOne({ _id: product._id }, { isActive: false });
    const res = await lookup(token, 'SLK40');

    expect(res.status).toBe(404);
    expect(res.body.message).toBe('PROD-000900 "SLICK 4T 10W-40 800ML" has this code but is archived');
  });

  it('answers 404 for an unknown code, 400 for none, 403 for a customer', async () => {
    const { token } = await createTestAdmin();
    expect((await lookup(token, 'NOPE-1')).status).toBe(404);
    expect((await request(app).get('/api/products/lookup?code=').set('Authorization', `Bearer ${token}`)).status).toBe(400);

    const customer = await createTestUser({ role: 'customer' });
    expect((await lookup(customer.token, 'SLK40')).status).toBe(403);
  });
});
