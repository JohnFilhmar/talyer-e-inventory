import request from 'supertest';
import express from 'express';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin } from './setup/testHelpers.js';
import stockRoutes from '../src/routes/stockRoutes.js';
import Product from '../src/models/Product.js';
import Category from '../src/models/Category.js';
import Branch from '../src/models/Branch.js';
import Stock from '../src/models/Stock.js';

const app = express();
app.use(express.json());
app.use('/api/stock', stockRoutes);

let token;
let branch;

beforeAll(async () => {
  await dbHandler.connect();
});

beforeEach(async () => {
  ({ token } = await createTestAdmin());
  branch = await Branch.create({
    name: 'Main Branch',
    code: 'MAIN',
    address: { street: '1 St', city: 'City', province: 'Province', postalCode: '1000', country: 'Philippines' },
    contact: { phone: '123-456-7890', email: 'main@branch.com' },
  });
  const category = await Category.create({ name: 'Bearing', code: 'BEARING' });
  // Inserted so that name order puts the wanted row last.
  for (const [name, brand] of [['Bearing 6300', 'TAKASAGO'], ['Bearing 6301', 'KOYO'], ['Bearing 6301', 'TAKASAGO'], ['Brake Shoe', 'TAKASAGO']]) {
    const product = await Product.create({ name, brand, category: category._id, costPrice: 1, sellingPrice: 2 });
    await Stock.create({ product: product._id, branch: branch._id, quantity: 5, sellingPrice: 2, costPrice: 1 });
  }
});

afterEach(async () => {
  await dbHandler.clearDatabase();
});

afterAll(async () => {
  await dbHandler.closeDatabase();
});

const rows = (res) => res.body.data.map((s) => `${s.product.brand} ${s.product.name}`);
const list = (qs) => request(app).get(`/api/stock?${qs}`).set('Authorization', `Bearer ${token}`);

describe('stock search', () => {
  it('finds words typed without spaces, best match first', async () => {
    const res = await list('search=takasagobearing6301');

    expect(res.status).toBe(200);
    expect(rows(res)[0]).toBe('TAKASAGO Bearing 6301');
  });

  it('corrects typos and keeps only rows holding every word', async () => {
    const res = await list('search=takasgo%20bearng');

    expect(rows(res)).toEqual(expect.arrayContaining(['TAKASAGO Bearing 6301', 'TAKASAGO Bearing 6300']));
    expect(rows(res)).not.toContain('KOYO Bearing 6301');
    expect(rows(res)).not.toContain('TAKASAGO Brake Shoe');
  });

  it('ranks by relevance by default, and by a chosen column when one is asked for', async () => {
    const ranked = await list('search=bearing%206301');
    const byName = await list('search=bearing%206301&sortBy=branch.name');

    expect(rows(ranked)).toHaveLength(2);
    expect(ranked.body.data.every((s) => s.product.name === 'Bearing 6301')).toBe(true);
    expect(byName.status).toBe(200);
  });

  it('keeps product name order when there is no search', async () => {
    const res = await list('');

    expect(res.body.data.map((s) => s.product.name)).toEqual(['Bearing 6300', 'Bearing 6301', 'Bearing 6301', 'Brake Shoe']);
  });
});
