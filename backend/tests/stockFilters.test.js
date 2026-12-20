import request from 'supertest';
import express from 'express';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin } from './setup/testHelpers.js';
import stockRoutes from '../src/routes/stockRoutes.js';
import Product from '../src/models/Product.js';
import Category from '../src/models/Category.js';
import Branch from '../src/models/Branch.js';
import Stock from '../src/models/Stock.js';
import MotorcycleModel from '../src/models/MotorcycleModel.js';

const app = express();
app.use(express.json());
app.use('/api/stock', stockRoutes);

let token;
let bearings;
let click;
let fuelCock;
let main;
let north;

const makeBranch = (name, code) =>
  Branch.create({
    name,
    code,
    address: { street: '1 St', city: 'City', province: 'Province', postalCode: '1000', country: 'Philippines' },
    contact: { phone: '123-456-7890', email: `${code.toLowerCase()}@branch.com` },
  });

beforeAll(async () => {
  await dbHandler.connect();
});

beforeEach(async () => {
  ({ token } = await createTestAdmin());
  north = await makeBranch('North Branch', 'NORTH');
  main = await makeBranch('Main Branch', 'MAIN');
  bearings = await Category.create({ name: 'Bearing', code: 'BEARING' });
  const fuel = await Category.create({ name: 'Fuel', code: 'FUEL' });
  click = await MotorcycleModel.create({ make: 'Honda', model: 'Click 125i' });

  const koyo = await Product.create({ name: 'Bearing 6301', brand: 'KOYO', category: bearings._id, costPrice: 1, sellingPrice: 120 });
  const takasago = await Product.create({
    name: 'Bearing 6300', brand: 'TAKASAGO', category: bearings._id, costPrice: 1, sellingPrice: 90,
    motorcycleModels: [click._id],
  });
  fuelCock = await Product.create({ name: 'Fuel Cock', brand: 'SLV', category: fuel._id, costPrice: 1, sellingPrice: 300 });

  for (const [product, price] of [[koyo, 120], [takasago, 90], [fuelCock, 300]]) {
    await Stock.create({ product: product._id, branch: main._id, quantity: 4, sellingPrice: price, costPrice: 1 });
  }
  await Stock.create({ product: fuelCock._id, branch: north._id, quantity: 0, sellingPrice: 310, costPrice: 1 });
});

afterEach(async () => {
  await dbHandler.clearDatabase();
});

afterAll(async () => {
  await dbHandler.closeDatabase();
});

const names = (res) => res.body.data.map((s) => s.product.name).sort();
const list = (qs) => request(app).get(`/api/stock?${qs}`).set('Authorization', `Bearer ${token}`);

describe('stock list filters shared with the product list', () => {
  it('filters by category', async () => {
    const res = await list(`category=${bearings._id}`);
    expect(res.status).toBe(200);
    expect(names(res)).toEqual(['Bearing 6300', 'Bearing 6301']);
  });

  it('filters by brand, ignoring case and matching part of it', async () => {
    expect(names(await list('brand=koy'))).toEqual(['Bearing 6301']);
  });

  it('filters by the motorcycles a product fits', async () => {
    expect(names(await list(`motorcycleModel=${click._id}`))).toEqual(['Bearing 6300']);
  });

  it('filters by the stock row selling price', async () => {
    expect(names(await list('minPrice=100&maxPrice=305'))).toEqual(['Bearing 6301', 'Fuel Cock']);
  });

  it('combines filters with search and branch, and an empty match stays empty', async () => {
    expect(names(await list(`search=bearing&brand=takasago&branch=${main._id}`))).toEqual(['Bearing 6300']);
    expect((await list(`category=${bearings._id}&brand=slv`)).body.data).toEqual([]);
  });

  it('rejects a malformed category id or a non-numeric price', async () => {
    expect((await list('category=nope')).status).toBe(400);
    expect((await list('minPrice=abc')).status).toBe(400);
  });
});

describe('GET /api/stock/product/:productId rows', () => {
  it('carries each stock id and available quantity, sorted by branch name', async () => {
    const res = await request(app).get(`/api/stock/product/${fuelCock._id}`).set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.branches.map((b) => [b.branch.name, b.quantity, b.availableQuantity])).toEqual([
      ['Main Branch', 4, 4],
      ['North Branch', 0, 0],
    ]);
    const ids = await Stock.find({ product: fuelCock._id }).distinct('_id');
    expect(res.body.data.branches.map((b) => b._id).sort()).toEqual(ids.map(String).sort());
  });
});
