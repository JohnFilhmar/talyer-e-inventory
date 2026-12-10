import request from 'supertest';
import express from 'express';
import * as dbHandler from './setup/dbHandler.js';
import { createTestAdmin } from './setup/testHelpers.js';
import productRoutes from '../src/routes/productRoutes.js';
import Product from '../src/models/Product.js';
import Category from '../src/models/Category.js';

const app = express();
app.use(express.json());
app.use('/api/products', productRoutes);

let token;
let category;

beforeAll(async () => {
  await dbHandler.connect();
});

beforeEach(async () => {
  ({ token } = await createTestAdmin());
  category = await Category.create({ name: 'Lubricants', code: 'LUBRICANTS' });
});

afterEach(async () => {
  await dbHandler.clearDatabase();
});

afterAll(async () => {
  await dbHandler.closeDatabase();
});

const create = (barcode, name = 'SLICK 4T 4STROKE 10W-40 800ML') =>
  request(app)
    .post('/api/products')
    .set('Authorization', `Bearer ${token}`)
    .send({ name, category: String(category._id), brand: 'Slick', costPrice: 0, sellingPrice: 0, barcode });

describe('product barcode rule', () => {
  // The reported case: a shop label shorter than 8 characters passed the form,
  // which has no minimum, and the API refused it with a bare 400.
  it.each(['SLK40', 'A1', 'OTK-01', '90793AF42701', '91202-KWN-901'])('accepts the alphanumeric code %s', async (barcode) => {
    const res = await create(barcode);

    expect(res.status).toBe(201);
    expect(res.body.data.barcode).toBe(barcode);
  });

  it.each(['SLK 40', 'https://slick.ph/p/1', 'SLK`40', 'A'.repeat(21)])('accepts the code %s that the old rule refused', async (barcode) => {
    const res = await create(barcode);

    expect(res.status).toBe(201);
    expect(res.body.data.barcode).toBe(barcode);
  });

  it.each([
    ['a tab', 'SLK\t40', 'control or invisible'],
    ['129 characters', 'A'.repeat(129), 'cannot exceed 128'],
  ])('rejects a code with %s, saying why', async (_label, barcode, message) => {
    const res = await create(barcode);

    expect(res.status).toBe(400);
    expect(res.body.errors.map((e) => e.message).join(' ')).toContain(message);
  });

  it('still treats a blank barcode as none', async () => {
    const res = await create('');

    expect(res.status).toBe(201);
    expect((await Product.findById(res.body.data._id).lean()).barcode).toBeUndefined();
  });

  it('accepts a short code on update too', async () => {
    const product = await Product.create({ name: 'Old', category: category._id, costPrice: 0, sellingPrice: 0 });
    const res = await request(app)
      .put(`/api/products/${product._id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ barcode: 'SLK40' });

    expect(res.status).toBe(200);
    expect((await Product.findById(product._id).lean()).barcode).toBe('SLK40');
  });
});
